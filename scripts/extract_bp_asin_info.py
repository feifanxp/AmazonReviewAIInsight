import json
import sqlite3
import os

# Define file paths
META_FILE = 'data/meta_Health_and_Household.jsonl'
REVIEWS_FILE = 'data/Health_and_Household.jsonl'
DB_PATH = 'ASININFO.db'

# Define target categories
TARGET_CATEGORIES = ["Blood Pressure Monitors", "Sphygmomanometers", "Wrist Blood Pressure Monitors", "Arm Blood Pressure Monitors"]

def create_tables(conn):
    cursor = conn.cursor()
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS products (
            parent_asin TEXT PRIMARY KEY,
            title TEXT,
            brand TEXT,
            main_category TEXT,
            average_rating REAL,
            rating_number INTEGER,
            price REAL,
            features TEXT,
            description TEXT,
            images TEXT,
            videos TEXT,
            store TEXT,
            details TEXT,
            categories TEXT
        )
    ''')
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS reviews (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            asin TEXT,
            parent_asin TEXT,
            rating REAL,
            title TEXT,
            text TEXT,
            user_id TEXT,
            timestamp INTEGER,
            helpful_vote INTEGER,
            verified_purchase INTEGER,
            images TEXT,
            FOREIGN KEY(parent_asin) REFERENCES products(parent_asin)
        )
    ''')
    conn.commit()

def is_target_product(categories):
    if not categories:
        return False
    # Check if any target category is in the product's category list
    for cat in categories:
        if any(target.lower() in cat.lower() for target in TARGET_CATEGORIES):
            return True
    return False

def process_metadata(conn):
    print("Processing metadata...")
    cursor = conn.cursor()
    target_asins = set()
    
    with open(META_FILE, 'r') as f:
        for line in f:
            try:
                item = json.loads(line)
                categories = item.get('categories', [])
                
                if is_target_product(categories):
                    parent_asin = item.get('parent_asin')
                    if not parent_asin:
                        continue
                        
                    target_asins.add(parent_asin)
                    
                    # Extract brand from details if available
                    details = item.get('details', {})
                    brand = details.get('Brand') or item.get('store')
                    
                    cursor.execute('''
                        INSERT OR REPLACE INTO products (
                            parent_asin, title, brand, main_category, average_rating, 
                            rating_number, price, features, description, images, 
                            videos, store, details, categories
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ''', (
                        parent_asin,
                        item.get('title'),
                        brand,
                        item.get('main_category'),
                        item.get('average_rating'),
                        item.get('rating_number'),
                        item.get('price'),
                        json.dumps(item.get('features')),
                        json.dumps(item.get('description')),
                        json.dumps(item.get('images')),
                        json.dumps(item.get('videos')),
                        item.get('store'),
                        json.dumps(details),
                        json.dumps(categories)
                    ))
            except json.JSONDecodeError:
                continue
    
    # Commit after processing all metadata
    try:
        conn.commit()
    except sqlite3.OperationalError as e:
        print(f"Error committing metadata: {e}")
        
    print(f"Found {len(target_asins)} target products.")
    return target_asins

def process_reviews(conn, target_asins):
    print("Processing reviews...")
    cursor = conn.cursor()
    count = 0
    
    with open(REVIEWS_FILE, 'r') as f:
        for line in f:
            try:
                review = json.loads(line)
                parent_asin = review.get('parent_asin')
                
                if parent_asin in target_asins:
                    cursor.execute('''
                        INSERT INTO reviews (
                            asin, parent_asin, rating, title, text, user_id, 
                            timestamp, helpful_vote, verified_purchase, images
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ''', (
                        review.get('asin'),
                        parent_asin,
                        review.get('rating'),
                        review.get('title'),
                        review.get('text'),
                        review.get('user_id'),
                        review.get('timestamp'),
                        review.get('helpful_vote'),
                        1 if review.get('verified_purchase') else 0,
                        json.dumps(review.get('images'))
                    ))
                    count += 1
                    if count % 1000 == 0:
                        print(f"Processed {count} reviews...")
                        conn.commit()
            except json.JSONDecodeError:
                continue
                
    conn.commit()
    print(f"Total reviews processed: {count}")

def main():
    if os.path.exists(DB_PATH):
        os.remove(DB_PATH)
        
    conn = sqlite3.connect(DB_PATH)
    try:
        create_tables(conn)
        target_asins = process_metadata(conn)
        if target_asins:
            process_reviews(conn, target_asins)
        else:
            print("No target products found.")
    finally:
        conn.close()
        print("Done.")

if __name__ == "__main__":
    main()
