---
name: Amazon Review Analysis App
overview: Build a local web application to analyze Amazon reviews using the Kimi LLM. The system will include an MCP server for database access, a FastAPI backend for data processing and analysis, and a React frontend for interaction.
todos:
  - id: 1-mcp-setup
    content: Create MCP server configuration for `data/bp_reviews.db` and verify connection.
    status: completed
  - id: 2-db-migration
    content: Add `brand` column to `reviews` table and create `analysis_results.db`.
    status: completed
  - id: 3-populate-brand
    content: Create script to populate `brand` column using local Ollama (qwen3.5:0.8b).
    status: completed
  - id: 4-backend-init
    content: Initialize FastAPI backend project structure.
    status: completed
  - id: 5-backend-filters
    content: Implement Filter APIs and Database Models.
    status: completed
  - id: 6-backend-llm
    content: Implement LLM Service (Kimi integration) and Batch Processing logic.
    status: completed
  - id: 7-frontend-init
    content: Initialize React Frontend project.
    status: completed
  - id: 8-frontend-filter
    content: Build Filter UI and Data Display.
    status: completed
  - id: 9-frontend-analysis
    content: Build Analysis UI and Progress Tracking.
    status: completed
  - id: 10-integration
    content: Integrate Frontend and Backend and perform end-to-end testing.
    status: completed
isProject: false
---

# Amazon Review Analysis App Plan

## 1. Environment Setup & MCP Integration

- **Goal:** Enable Cursor (and potentially the app) to interact with `data/bp_reviews.db` via MCP.
- **Action:**
  - Create a `sqlite` MCP server configuration in `.cursor/mcp.json` (or equivalent) pointing to `data/bp_reviews.db`. (Completed)
  - Verify the connection by querying the database via Cursor's MCP tool. (Completed)

## 2. Database Schema Update

- **Goal:** Add the missing `brand` column to support the filtering requirement.
- **Action:**
  - Create a migration script to add `brand` column to the `reviews` table. (Completed)
  - Create a script to populate the `brand` column using local Ollama (qwen3.5:0.8b) to extract brand names from product titles. (In Progress - Script running)
  - Create a new SQLite database `data/analysis_results.db` to store analysis outputs (Schema: `id`, `batch_id`, `analysis_type`, `result`, `created_at`). (Completed)

## 3. Backend Development (FastAPI)

- **Goal:** Serve data to frontend and handle LLM interactions.
- **Tech Stack:** Python, FastAPI, SQLAlchemy (or raw SQLite), OpenAI SDK (for Kimi API).
- **Key Components:**
  - **API Endpoints:**
    - `GET /filters`: Get unique ASINs, Categories, Brands. (Implemented)
    - `GET /reviews`: Fetch reviews based on filters. (Implemented)
    - `POST /analyze`: Trigger analysis (accepts filters + analysis types). (Implemented)
    - `GET /analysis/status/{task_id}`: Check progress. (Implemented)
    - `GET /analysis/result/{task_id}`: Get final results. (Implemented)
  - **LLM Service:**
    - Integration with Kimi (Moonshot AI) API.
    - **Batch Processing:** Logic to chunk reviews (e.g., 50 at a time).
    - **Prompt Management:** Templates for "Sentiment", "User Persona", "Buying Motivation", etc.
    - **Aggregation:** Logic to combine batch results into a final summary.

## 4. Frontend Development (React + Vite)

- **Goal:** User interface for filtering and analysis.
- **Tech Stack:** React, Tailwind CSS, Shadcn UI (optional).
- **Pages:**
  - **Dashboard:**
    - **Filter Section:** Dropdowns/Inputs for ASIN, Category, Brand.
    - **Data Preview:** Table showing filtered reviews.
  - **Analysis Section:**
    - **Configuration:** Checkboxes for analysis dimensions (Sentiment, Persona, etc.).
    - **Progress:** Visual progress bar and status logs (e.g., "Processing Batch 1/5...").
    - **Results:** Display of the final analysis report.

## 5. Integration & Testing

- **Goal:** Ensure end-to-end functionality.
- **Action:**
  - Connect Frontend to Backend API.
  - Test the full flow: Filter -> Analyze -> Wait -> View Results.
  - Verify Kimi API integration and costs/limits (mocking if necessary).

