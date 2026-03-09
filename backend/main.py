from datetime import datetime, timedelta, timezone
from fastapi import FastAPI, Depends, HTTPException, UploadFile, File, Form
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session
from sqlalchemy import or_
from .database import get_reviews_db
from .models import Review, Product
from .services.llm_service import call_llm_with_prompt, expand_focus_to_keywords, translate_reviews_batch
import json
import csv
import io
from typing import Optional, List, Tuple
from pydantic import BaseModel
from dotenv import load_dotenv

load_dotenv()

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

def _subcategory_filter(Product, subcategory: str):
    """Filter Product by subcategory: automatic / wrist / other (其他)."""
    auto_cond = or_(
        Product.title.ilike("%automatic%"),
        Product.categories.ilike("%automatic%"),
    )
    wrist_cond = or_(
        Product.title.ilike("%wrist%"),
        Product.categories.ilike("%wrist%"),
    )
    if subcategory == "automatic":
        return auto_cond
    if subcategory == "wrist":
        return wrist_cond
    if subcategory == "other":
        return ~auto_cond & ~wrist_cond
    return None


@app.get("/filters")
def get_filters(
    brand: Optional[str] = None,
    subcategory: Optional[str] = None,
    db: Session = Depends(get_reviews_db),
):
    products = db.query(Product)
    sub_cond = _subcategory_filter(Product, subcategory) if subcategory else None
    if sub_cond is not None:
        products = products.filter(sub_cond)
    brands = [p[0] for p in products.with_entities(Product.brand).distinct().all() if p[0]]

    asin_query = db.query(Product.parent_asin)
    if brand:
        asin_query = asin_query.filter(Product.brand == brand)
    if sub_cond is not None:
        asin_query = asin_query.filter(sub_cond)

    asins = [a[0] for a in asin_query.all() if a[0]]

    return {
        "brands": sorted(brands),
        "asins": sorted(asins),
    }


def _main_image_url(images_text: Optional[str]) -> Optional[str]:
    """从 product.images JSON 中取头图 URL：优先 hi_res，其次 large，再次 thumb；优先 variant MAIN。"""
    if not images_text:
        return None
    try:
        arr = json.loads(images_text)
        if not arr or not isinstance(arr, list):
            return None
        # 优先 MAIN 变体
        for obj in arr:
            if isinstance(obj, dict) and obj.get("variant") == "MAIN":
                return obj.get("hi_res") or obj.get("large") or obj.get("thumb")
        # 否则取第一张，优先 hi_res > large > thumb
        obj = arr[0]
        if isinstance(obj, dict):
            return obj.get("hi_res") or obj.get("large") or obj.get("thumb")
        return None
    except (json.JSONDecodeError, TypeError):
        return None


@app.get("/product/{asin}/image")
def get_product_image(asin: str, db: Session = Depends(get_reviews_db)):
    """根据 ASIN（parent_asin）返回产品头图 URL。"""
    product = db.query(Product).filter(Product.parent_asin == asin).first()
    if not product:
        return {"imageUrl": None, "title": None}
    url = _main_image_url(product.images)
    return {"imageUrl": url, "title": product.title}


@app.get("/reviews")
def get_reviews(
    asin: Optional[str] = None,
    brand: Optional[str] = None,
    subcategory: Optional[str] = None,
    start_date: Optional[str] = None,  # YYYY-MM-DD
    end_date: Optional[str] = None,    # YYYY-MM-DD
    limit: Optional[int] = None,
    db: Session = Depends(get_reviews_db),
):
    query = db.query(Review, Product).join(Product, Review.parent_asin == Product.parent_asin)

    if brand:
        query = query.filter(Product.brand == brand)

    if asin:
        query = query.filter((Review.parent_asin == asin) | (Review.asin == asin))

    sub_cond = _subcategory_filter(Product, subcategory) if subcategory else None
    if sub_cond is not None:
        query = query.filter(sub_cond)

    try:
        if start_date:
            start_dt = datetime.strptime(start_date, "%Y-%m-%d").replace(tzinfo=timezone.utc)
            start_ts_ms = int(start_dt.timestamp() * 1000)
            query = query.filter(Review.timestamp >= start_ts_ms)

        if end_date:
            end_dt = datetime.strptime(end_date, "%Y-%m-%d").replace(tzinfo=timezone.utc) + timedelta(days=1)
            end_ts_ms = int(end_dt.timestamp() * 1000)
            query = query.filter(Review.timestamp < end_ts_ms)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid date format. Use YYYY-MM-DD.")

    query = query.order_by(Review.timestamp.desc())
    if limit is not None:
        query = query.limit(limit)

    rows = query.all()
    return [
        {
            "id": review.id,
            "asin": review.asin,
            "parent_asin": review.parent_asin,
            "brand": product.brand,
            "product_title": product.title,
            "rating": review.rating,
            "title": review.title,
            "text": review.text,
            "timestamp": review.timestamp
        }
        for review, product in rows
    ]


# ---------- 评论分析（CSV 导入 + 自定义 Prompt 批量分析） ----------

REVIEW_COLUMN_NAMES = ("review", "text", "body", "content", "评论", "内容", "review_text", "review_body")
RATING_COLUMN_NAMES = ("rating", "星级", "stars", "star", "score", "评分")


def _normalize_rating(raw: str) -> Optional[int]:
    """将星级字符串转为 1～5 的整数，无法识别则返回 None。"""
    if raw is None:
        return None
    s = str(raw).strip()
    if not s:
        return None
    # 纯数字
    if s.isdigit():
        n = int(s)
        if 1 <= n <= 5:
            return n
        return None
    # 如 "5星"、"4.0"
    for c in s:
        if c.isdigit():
            n = int(c)
            if 1 <= n <= 5:
                return n
            return None
    return None


def _parse_reviews_from_csv(content: bytes) -> List[tuple]:
    """
    解析 CSV，返回 [(评论文本, 星级), ...]。
    星级为 1～5 或 None（无星级列时）。保证与 CSV 行顺序一致，便于按星级排序后按序发送。
    """
    try:
        text = content.decode("utf-8-sig").strip()
    except UnicodeDecodeError:
        text = content.decode("gbk", errors="replace").strip()
    reader = csv.reader(io.StringIO(text))
    rows = list(reader)
    if not rows:
        return []
    first = [str(c).strip() for c in rows[0]]
    first_lower = [c.lower() for c in first]
    review_col_index = 0
    rating_col_index = -1
    has_header = False
    for name in REVIEW_COLUMN_NAMES:
        if name.lower() in first_lower:
            review_col_index = first_lower.index(name.lower())
            has_header = True
            break
    for name in RATING_COLUMN_NAMES:
        if name.lower() in first_lower:
            rating_col_index = first_lower.index(name.lower())
            has_header = True
            break
    data_rows = rows[1:] if has_header else rows
    result = []
    for row in data_rows:
        if not row:
            continue
        text_cell = row[review_col_index] if review_col_index < len(row) else (row[0] if row else "")
        text_val = str(text_cell).strip()
        if not text_val:
            continue
        rating_val = None
        if rating_col_index >= 0 and rating_col_index < len(row):
            rating_val = _normalize_rating(row[rating_col_index])
        result.append((text_val, rating_val))
    return result


def _sse_message(event: str, data: dict) -> str:
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"


def _stream_comment_analysis(
    file_content: bytes,
    prompt: str,
    batch_size: int,
):
    """按星级分组：先发完同一星级的批次，再发下一星级，避免混星。"""
    rows = _parse_reviews_from_csv(file_content)  # [(text, rating), ...]
    if not rows:
        yield _sse_message("error", {"message": "CSV 中未解析到任何评论"})
        return

    # 按星级分组，星级顺序：5 -> 4 -> 3 -> 2 -> 1 -> None（无星级）
    def rating_order(r: Optional[int]) -> int:
        if r is None:
            return -1
        return -r  # 5 优先

    groups: dict = {}
    for text, rating in rows:
        key = rating if rating is not None else None
        if key not in groups:
            groups[key] = []
        groups[key].append(text)
    # 排序：5, 4, 3, 2, 1, None
    sorted_ratings = sorted(groups.keys(), key=lambda r: (r is None, -(r or 0)))

    batches_with_rating: List[Tuple[int, Optional[int], List[str]]] = []
    global_index = 0
    for rating in sorted_ratings:
        texts = groups[rating]
        for i in range(0, len(texts), batch_size):
            batch = texts[i : i + batch_size]
            batches_with_rating.append((global_index, rating, batch))
            global_index += 1

    total_batches = len(batches_with_rating)
    total_reviews = len(rows)

    for batch_index, rating, batch in batches_with_rating:
        rating_label = f"{rating}星" if rating is not None else "未分级"
        batch_text = "\n".join([f"{idx + 1}. {t}" for idx, t in enumerate(batch)])
        yield _sse_message(
            "progress",
            {
                "current": batch_index + 1,
                "total": total_batches,
                "message": f"正在分析 {rating_label} 第 {batch_index + 1}/{total_batches} 批（本批 {len(batch)} 条）",
                "rating": rating,
            },
        )
        try:
            result_json_str = call_llm_with_prompt(batch_text, prompt)
            try:
                result_data = json.loads(result_json_str)
            except json.JSONDecodeError:
                result_data = {"raw": result_json_str, "parse_error": True}
        except Exception as e:
            result_data = {"error": str(e)}
        yield _sse_message(
            "result",
            {
                "batch_index": batch_index,
                "batch_size": len(batch),
                "rating": rating,
                "rating_label": rating_label,
                "result": result_data,
            },
        )
    yield _sse_message(
        "done",
        {"total_batches": total_batches, "total_reviews": total_reviews, "message": "全部分析完成"},
    )


@app.post("/comment-analysis/analyze")
async def comment_analysis_analyze(
    file: UploadFile = File(...),
    prompt: str = Form(...),
    batch_size: int = Form(10),
):
    """上传 CSV 评论文件，按批次用自定义 Prompt 调用大模型分析，通过 SSE 返回进度与每批结果。"""
    if not file.filename or not file.filename.lower().endswith(".csv"):
        raise HTTPException(status_code=400, detail="请上传 CSV 文件")
    if batch_size < 1 or batch_size > 50:
        raise HTTPException(status_code=400, detail="batch_size 须在 1～50 之间")
    content = await file.read()
    return StreamingResponse(
        _stream_comment_analysis(content, prompt.strip(), batch_size),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


# ---------- 关注点反查：拆解关键词（可确认/编辑）→ DB 检索 → 翻译逐条展示 ----------

class FocusLookupExpandRequest(BaseModel):
    focus_area: str


class FocusLookupRunRequest(BaseModel):
    keywords: List[str]
    asin: Optional[str] = None
    brand: Optional[str] = None
    subcategory: Optional[str] = None
    ratings: Optional[List[int]] = None  # 1-5 星多选，空表示不按星级筛选
    limit: int = 20


@app.post("/focus-lookup/expand-keywords")
def focus_lookup_expand_keywords(body: FocusLookupExpandRequest):
    """根据关注点拆解出最多 15 个英文关键词，供用户确认或编辑后再反查。"""
    focus = (body.focus_area or "").strip()
    if not focus:
        raise HTTPException(status_code=400, detail="请填写关注点")
    keywords = expand_focus_to_keywords(focus, max_keywords=15)
    if not keywords:
        keywords = [focus]
    return {"keywords": keywords}


@app.post("/focus-lookup")
def focus_lookup(
    body: FocusLookupRunRequest,
    db: Session = Depends(get_reviews_db),
):
    """用确认后的关键词做反查：SSE 流式返回检索数量、翻译进度与最终结果。"""
    keywords = [str(k).strip() for k in (body.keywords or []) if k]
    if not keywords:
        raise HTTPException(status_code=400, detail="请至少提供一个关键词")

    limit = max(1, min(50, body.limit))
    query = db.query(Review, Product).join(Product, Review.parent_asin == Product.parent_asin)
    if body.brand:
        query = query.filter(Product.brand == body.brand)
    if body.asin:
        query = query.filter((Review.parent_asin == body.asin) | (Review.asin == body.asin))
    sub_cond = _subcategory_filter(Product, body.subcategory) if body.subcategory else None
    if sub_cond is not None:
        query = query.filter(sub_cond)
    if body.ratings:
        valid = [float(r) for r in body.ratings if r in (1, 2, 3, 4, 5)]
        if valid:
            query = query.filter(Review.rating.in_(valid))

    # 仅用用户确认的关键词做精确匹配，不拆词，避免误命中（如 "guest mode" 不应匹配只含 "mode" 的评论）
    keyword_conds = [
        or_(Review.title.ilike(f"%{k}%"), Review.text.ilike(f"%{k}%"))
        for k in keywords
    ]
    query = query.filter(or_(*keyword_conds)).order_by(Review.timestamp.desc()).limit(limit)
    rows = query.all()

    def generate():
        try:
            yield _sse_message("keywords", {"keywords": keywords})
            yield _sse_message("search_done", {"count": len(rows)})
            # 先发完整评论列表（译文为空），前端可立即展示
            reviews_out = []
            for review, product in rows:
                reviews_out.append({
                    "id": review.id,
                    "asin": review.asin,
                    "parent_asin": review.parent_asin,
                    "rating": review.rating,
                    "title": review.title or "",
                    "text": review.text or "",
                    "translated_title": "",
                    "translated_text": "",
                    "product_title": product.title,
                    "brand": product.brand,
                    "product_image_url": _main_image_url(product.images),
                })
            yield _sse_message("reviews", {"keywords": keywords, "reviews": reviews_out})
            # 再按批翻译，每批返回后发 translation_batch 供前端增量更新
            total = len(rows)
            batch_size = 10
            for start in range(0, total, batch_size):
                end = min(start + batch_size, total)
                batch_rows = rows[start:end]
                yield _sse_message(
                    "progress",
                    {"current": end, "total": total, "message": f"正在翻译第 {start + 1}-{end}/{total} 条"},
                )
                batch_items = [(r.title or "", r.text or "") for r, _ in batch_rows]
                translated_list = translate_reviews_batch(batch_items)
                yield _sse_message(
                    "translation_batch",
                    {"offset": start, "translations": translated_list},
                )
            yield _sse_message("done", {"keywords": keywords})
        except Exception as e:
            yield _sse_message("error", {"message": str(e)})

    return StreamingResponse(
        generate(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
