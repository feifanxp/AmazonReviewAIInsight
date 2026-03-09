import os
from openai import OpenAI
from typing import List, Dict, Any, Optional
import json
import time

# 大模型调用参数均从 .env 读取，便于核对与切换
def _get_client():
    api_key = os.getenv("LLM_API_KEY") or os.getenv("MOONSHOT_API_KEY")
    base_url = os.getenv("LLM_BASE_URL", "https://api.moonshot.cn/v1")
    if not api_key:
        return None
    return OpenAI(api_key=api_key, base_url=base_url.rstrip("/"))

PROMPTS = {
    "sentiment": """
Analyze the sentiment of the following reviews. 
Return a JSON object with:
- "positive_count": number of positive reviews
- "negative_count": number of negative reviews
- "neutral_count": number of neutral reviews
- "summary": a brief summary of the overall sentiment
- "key_themes": list of main themes mentioned

Reviews:
{reviews_text}
""",
    "user_persona": """
Based on the following reviews, create a user persona profile.
Return a JSON object with:
- "demographics": inferred age, gender, location (if any)
- "needs": what are they looking for?
- "pain_points": what problems are they trying to solve?
- "usage_scenarios": where and how do they use the product?

Reviews:
{reviews_text}
""",
    "buying_motivation": """
Analyze the buying motivation from the reviews.
Return a JSON object with:
- "primary_motivations": list of main reasons for purchase (e.g., health, gift, replacement)
- "triggers": specific events that triggered the purchase
- "decision_factors": what features influenced the decision (price, brand, reviews)

Reviews:
{reviews_text}
""",
    "keywords": """
Extract key phrases and keywords from the reviews.
Return a JSON object with:
- "positive_keywords": list of keywords associated with positive sentiment
- "negative_keywords": list of keywords associated with negative sentiment
- "feature_keywords": list of product features mentioned often

Reviews:
{reviews_text}
"""
}

def _chat_completion(client: OpenAI, messages: list, **kwargs) -> str:
    model = os.getenv("LLM_MODEL", "moonshot-v1-8k")
    temperature = float(os.getenv("LLM_TEMPERATURE", "0.3"))
    return client.chat.completions.create(
        model=model,
        messages=messages,
        temperature=temperature,
        **kwargs,
    ).choices[0].message.content


def call_llm(reviews_text: str, dimension: str) -> str:
    client = _get_client()
    if not client:
        return json.dumps({"error": "LLM_API_KEY 或 MOONSHOT_API_KEY 未设置"})

    prompt_template = PROMPTS.get(dimension)
    if not prompt_template:
        return json.dumps({"error": f"Unknown dimension: {dimension}"})
        
    prompt = prompt_template.format(reviews_text=reviews_text)
    
    try:
        content = _chat_completion(
            client,
            [
                {"role": "system", "content": os.getenv("LLM_SYSTEM_MESSAGE", "You are a helpful data analyst assistant. You output strictly valid JSON.")},
                {"role": "user", "content": prompt},
            ],
            response_format={"type": "json_object"},
        )
        return content
    except Exception as e:
        print(f"LLM Call Error: {e}")
        return json.dumps({"error": str(e)})


def expand_focus_to_keywords(focus: str, max_keywords: Optional[int] = None) -> List[str]:
    """根据用户给出的关注点，用大模型拆解出一组用于检索的关键词。max_keywords 为 None 时会做短语拆词扩展，否则只返回至多 max_keywords 个关键词。"""
    client = _get_client()
    if not client:
        return []
    cap = max_keywords if max_keywords is not None else 15
    prompt = f"""用户关注点：{focus}

请将该关注点拆解为**最多 {cap} 个**仅英文的关键词或短语，用于在英文亚马逊评论中检索。
要求：同时包含单词和短语（如 battery、batteries、battery life、charging），单复数与常见说法都要有。
直接返回一个 JSON 对象，格式：{{ "keywords": ["keyword1", "keyword2", ...] }}，不要其他说明。"""
    try:
        content = _chat_completion(
            client,
            [
                {"role": "system", "content": "You are a helpful assistant. Output strictly valid JSON only."},
                {"role": "user", "content": prompt},
            ],
            response_format={"type": "json_object"},
        )
        data = json.loads(content)
        keywords = data.get("keywords") or data.get("keywords_list") or []
        base_list = [str(k).strip() for k in keywords if k][:cap]
        if max_keywords is not None:
            return base_list
        # 把短语拆成单词一并检索，提高命中
        expanded = set(base_list)
        for kw in base_list:
            for word in kw.split():
                w = word.strip()
                if len(w) > 2:
                    expanded.add(w)
        return list(expanded)
    except Exception as e:
        print(f"LLM expand_focus_to_keywords Error: {e}")
        return []


def translate_review(title: str, text: str) -> Dict[str, str]:
    """将单条评论翻译为中文。返回 {{ "title": "...", "text": "..." }}。"""
    results = translate_reviews_batch([(title, text)])
    return results[0] if results else {"title": title or "", "text": text or ""}


def translate_reviews_batch(items: List[tuple]) -> List[Dict[str, str]]:
    """批量翻译评论，每批最多 10 条。items 为 [(title, text), ...]，返回 [{{"title","text"}}, ...]。"""
    client = _get_client()
    if not client or not items:
        return [{"title": t or "", "text": x or ""} for t, x in items]
    batch_size = 10
    all_results = []
    for i in range(0, len(items), batch_size):
        batch = items[i : i + batch_size]
        numbered = []
        for j, (title, text) in enumerate(batch):
            numbered.append(f"{j + 1}. 标题：{title or '(无)'}\n   内容：{text or '(无)'}")
        combined = "\n\n".join(numbered)
        prompt = f"""请将以下 {len(batch)} 条亚马逊评论的标题和内容翻译成中文。若原文已是中文，则整理为通顺的中文表述。
直接返回一个 JSON 对象，格式：{{ "translations": [{{"title": "翻译后的标题", "text": "翻译后的内容"}}, ...] }}，数组长度必须为 {len(batch)}，顺序与输入一致，不要其他说明。

原文：
{combined}"""
        try:
            content = _chat_completion(
                client,
                [
                    {"role": "system", "content": "You are a helpful translator. Output strictly valid JSON only."},
                    {"role": "user", "content": prompt},
                ],
                response_format={"type": "json_object"},
            )
            data = json.loads(content)
            trans = data.get("translations") or data.get("results") or []
            for k, (t, x) in enumerate(batch):
                if k < len(trans) and isinstance(trans[k], dict):
                    all_results.append({
                        "title": str(trans[k].get("title", t or "")).strip() or (t or ""),
                        "text": str(trans[k].get("text", x or "")).strip() or (x or ""),
                    })
                else:
                    all_results.append({"title": t or "", "text": x or ""})
        except Exception as e:
            print(f"LLM translate_reviews_batch Error: {e}")
            for t, x in batch:
                all_results.append({"title": t or "", "text": x or ""})
    return all_results


def call_llm_with_prompt(reviews_text: str, user_prompt: str) -> str:
    """使用用户给定的 Prompt 分析评论。Prompt 中需包含占位符 {reviews_text}。"""
    client = _get_client()
    if not client:
        return json.dumps({"error": "LLM_API_KEY 或 MOONSHOT_API_KEY 未设置"})
    if "{reviews_text}" not in user_prompt:
        return json.dumps({"error": "Prompt 中需包含占位符 {reviews_text}"})
    prompt = user_prompt.format(reviews_text=reviews_text)
    system_msg = os.getenv("LLM_SYSTEM_MESSAGE", "You are a helpful data analyst assistant. You output strictly valid JSON unless the user asks otherwise.")
    try:
        content = _chat_completion(
            client,
            [
                {"role": "system", "content": system_msg},
                {"role": "user", "content": prompt},
            ],
            response_format={"type": "json_object"},
        )
        return content
    except Exception as e:
        print(f"LLM Call Error: {e}")
        return json.dumps({"error": str(e)})

def aggregate_results(results: List[Dict[str, Any]], dimension: str) -> Dict[str, Any]:
    # Simple aggregation for now - just concatenating summaries or counts
    # In a real app, we might use LLM to summarize the summaries
    
    aggregated = {
        "dimension": dimension,
        "batch_count": len(results),
        "combined_summary": "Aggregation not fully implemented yet."
    }
    
    # Example specific aggregation logic
    if dimension == "sentiment":
        total_pos = sum(r.get("positive_count", 0) for r in results if isinstance(r, dict))
        total_neg = sum(r.get("negative_count", 0) for r in results if isinstance(r, dict))
        aggregated["total_positive"] = total_pos
        aggregated["total_negative"] = total_neg
        
    return aggregated
