from sqlalchemy import Column, Integer, String, Float, DateTime, Text, ForeignKey, TIMESTAMP, func
from sqlalchemy.orm import relationship
from .database import Base, engine_analysis

class Product(Base):
    __tablename__ = "products"
    
    parent_asin = Column(String, primary_key=True, index=True)
    title = Column(Text)
    brand = Column(String, index=True)
    main_category = Column(String)
    average_rating = Column(Float)
    rating_number = Column(Integer)
    price = Column(Float)
    features = Column(Text)
    description = Column(Text)
    images = Column(Text)
    videos = Column(Text)
    store = Column(String)
    details = Column(Text)
    categories = Column(Text)
    
    reviews = relationship("Review", back_populates="product")

class Review(Base):
    __tablename__ = "reviews"
    
    id = Column(Integer, primary_key=True, index=True)
    asin = Column(String, index=True)
    parent_asin = Column(String, ForeignKey("products.parent_asin"))
    rating = Column(Float)
    title = Column(Text)
    text = Column(Text)
    user_id = Column(String)
    timestamp = Column(Integer)
    helpful_vote = Column(Integer)
    verified_purchase = Column(Integer)
    images = Column(Text)
    
    product = relationship("Product", back_populates="reviews")

class AnalysisTask(Base):
    __tablename__ = "analysis_tasks"
    
    id = Column(Integer, primary_key=True, index=True)
    status = Column(String, default="pending")  # pending, processing, completed, failed
    filters = Column(Text)  # JSON string of filters used
    created_at = Column(DateTime, default=func.now())
    completed_at = Column(DateTime, nullable=True)
    
    results = relationship("AnalysisResult", back_populates="task")

class AnalysisResult(Base):
    __tablename__ = "analysis_results"
    
    id = Column(Integer, primary_key=True, index=True)
    task_id = Column(Integer, ForeignKey("analysis_tasks.id"))
    batch_index = Column(Integer)
    dimension = Column(String)  # sentiment, persona, etc.
    raw_output = Column(Text)
    processed_result = Column(Text)
    created_at = Column(DateTime, default=func.now())
    
    task = relationship("AnalysisTask", back_populates="results")

# Create tables for analysis DB (reviews DB is already created)
Base.metadata.create_all(bind=engine_analysis)
