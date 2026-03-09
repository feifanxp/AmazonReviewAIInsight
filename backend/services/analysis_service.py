import json
import time
from sqlalchemy import func
from sqlalchemy.orm import Session
from ..database import SessionLocalReviews, SessionLocalAnalysis
from ..models import Review, AnalysisTask, AnalysisResult
from .llm_service import call_llm
from typing import List, Dict, Any

def run_analysis_task(task_id: int, filters: Dict[str, Any], dimensions: List[str]):
    db_reviews = SessionLocalReviews()
    db_analysis = SessionLocalAnalysis()
    
    try:
        # Update task status
        task = db_analysis.query(AnalysisTask).filter(AnalysisTask.id == task_id).first()
        task.status = "processing"
        db_analysis.commit()
        
        # Fetch reviews
        query = db_reviews.query(Review)
        if filters.get("asin"):
            query = query.filter(Review.asin == filters["asin"])
        if filters.get("category"):
            query = query.filter(Review.category == filters["category"])
        if filters.get("brand"):
            query = query.filter(Review.brand == filters["brand"])
            
        reviews = query.limit(100).all()  # Limit for now
        
        if not reviews:
            task.status = "completed"
            task.completed_at = func.now()
            db_analysis.commit()
            return

        # Process in batches
        BATCH_SIZE = 10
        batches = [reviews[i:i + BATCH_SIZE] for i in range(0, len(reviews), BATCH_SIZE)]
        
        for i, batch in enumerate(batches):
            batch_text = "\n".join([f"{r.title}: {r.text}" for r in batch])
            
            for dimension in dimensions:
                # Call LLM
                try:
                    result_json_str = call_llm(batch_text, dimension)
                    # Try to parse JSON
                    try:
                        result_data = json.loads(result_json_str)
                    except json.JSONDecodeError:
                        result_data = {"raw_text": result_json_str, "error": "Failed to parse JSON"}
                except Exception as e:
                    print(f"LLM call failed for batch {i}, dimension {dimension}: {e}")
                    result_json_str = json.dumps({"error": str(e)})
                    result_data = {"error": str(e)}

                # Store result
                analysis_result = AnalysisResult(
                    task_id=task_id,
                    batch_index=i,
                    dimension=dimension,
                    raw_output=result_json_str,
                    processed_result=json.dumps(result_data)
                )
                db_analysis.add(analysis_result)
            
            db_analysis.commit()
            
        task.status = "completed"
        task.completed_at = func.now()
        db_analysis.commit()
        
    except Exception as e:
        print(f"Error in analysis task {task_id}: {e}")
        task.status = "failed"
        db_analysis.commit()
    finally:
        db_reviews.close()
        db_analysis.close()
