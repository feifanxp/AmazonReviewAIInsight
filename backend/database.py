from sqlalchemy import create_engine
from sqlalchemy.ext.declarative import declarative_base
from sqlalchemy.orm import sessionmaker
import os

# Paths to databases
BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
REVIEWS_DB_URL = f"sqlite:///{os.path.join(BASE_DIR, 'ASININFO.db')}"
ANALYSIS_DB_URL = f"sqlite:///{os.path.join(BASE_DIR, 'data', 'analysis_results.db')}"

# Create engines
engine_reviews = create_engine(REVIEWS_DB_URL, connect_args={"check_same_thread": False})
engine_analysis = create_engine(ANALYSIS_DB_URL, connect_args={"check_same_thread": False})

# Create sessions
SessionLocalReviews = sessionmaker(autocommit=False, autoflush=False, bind=engine_reviews)
SessionLocalAnalysis = sessionmaker(autocommit=False, autoflush=False, bind=engine_analysis)

Base = declarative_base()

# Dependency to get DB session
def get_reviews_db():
    db = SessionLocalReviews()
    try:
        yield db
    finally:
        db.close()

def get_analysis_db():
    db = SessionLocalAnalysis()
    try:
        yield db
    finally:
        db.close()
