import sqlite3
import requests
import json
import time

import os

# Disable proxies for localhost
os.environ['NO_PROXY'] = 'localhost,127.0.0.1'
# Or explicitly unset them if needed, but NO_PROXY is cleaner
# os.environ.pop('HTTP_PROXY', None)
# os.environ.pop('HTTPS_PROXY', None)

DB_PATH = 'data/bp_reviews.db'
ANALYSIS_DB_PATH = 'data/analysis_results.db'
OLLAMA_URL = 'http://localhost:11434/api/generate'
MODEL_NAME = 'qwen2:0.5b'

def init_dbs():
    # 1. Update existing DB
    print(f"Connecting to {DB_PATH}...")
    conn_reviews = sqlite3.connect(DB_PATH)
    cursor_reviews = conn_reviews.cursor()
    
    # Check if 'brand' column exists
    cursor_reviews.execute("PRAGMA table_info(reviews)")
    columns = [info[1] for info in cursor_reviews.fetchall()]
    
    if 'brand' not in columns:
        print("Adding 'brand' column to reviews table...")
        cursor_reviews.execute("ALTER TABLE reviews ADD COLUMN brand TEXT")
        conn_reviews.commit()
    else:
        print("'brand' column already exists.")

    # 2. Create new DB
    print(f"Creating/Connecting to {ANALYSIS_DB_PATH}...")
    conn_analysis = sqlite3.connect(ANALYSIS_DB_PATH)
    conn_analysis.execute('''
        CREATE TABLE IF NOT EXISTS analysis_tasks (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            status TEXT DEFAULT 'pending',
            filters TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            completed_at TIMESTAMP
        )
    ''')
    conn_analysis.execute('''
        CREATE TABLE IF NOT EXISTS analysis_results (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            task_id INTEGER,
            batch_index INTEGER,
            dimension TEXT,
            raw_output TEXT,
            processed_result TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY(task_id) REFERENCES analysis_tasks(id)
        )
    ''')
    conn_analysis.commit()
    print("Analysis database initialized.")
    
    conn_analysis.close()
    return conn_reviews

def get_brand_from_ollama(title):
    prompt = f"""Extract the brand name from the product title below. 
Return ONLY the brand name. Do not include any other text, explanation, or punctuation.
If the brand is not clear, return "Unknown".

Title: "{title}"
Brand:"""
    
    payload = {
        "model": MODEL_NAME,
        "prompt": prompt,
        "stream": False,
        "options": {
            "temperature": 0.1
        }
    }
    
    try:
        response = requests.post(OLLAMA_URL, json=payload, proxies={"http": None, "https": None})
        response.raise_for_status()
        result = response.json()
        brand = result.get('response', '').strip()
        # Cleanup: remove quotes if present
        brand = brand.replace('"', '').replace("'", "").strip()
        # Split by newline if multiple lines (take first)
        brand = brand.split('\n')[0].strip()
        return brand
    except Exception as e:
        print(f"Error calling Ollama: {e}")
        return None

def populate_brands(conn):
    cursor = conn.cursor()
    
    # Get total count of rows with missing brand
    cursor.execute("SELECT COUNT(*) FROM reviews WHERE brand IS NULL OR brand = ''")
    total_missing = cursor.fetchone()[0]
    print(f"Found {total_missing} reviews with missing brand.")
    
    if total_missing == 0:
        return

    # Process in batches
    BATCH_SIZE = 10
    processed_count = 0
    
    while True:
        cursor.execute("SELECT id, title FROM reviews WHERE brand IS NULL OR brand = '' LIMIT ?", (BATCH_SIZE,))
        rows = cursor.fetchall()
        
        if not rows:
            break
            
        print(f"Processing batch of {len(rows)} reviews...")
        
        for row_id, title in rows:
            brand = get_brand_from_ollama(title)
            if brand:
                print(f"  ID {row_id}: '{title[:30]}...' -> Brand: {brand}")
                cursor.execute("UPDATE reviews SET brand = ? WHERE id = ?", (brand, row_id))
            else:
                print(f"  ID {row_id}: Failed to extract brand.")
        
        conn.commit()
        processed_count += len(rows)
        print(f"Progress: {processed_count}/{total_missing}")

if __name__ == "__main__":
    conn = init_dbs()
    try:
        populate_brands(conn)
    finally:
        conn.close()
