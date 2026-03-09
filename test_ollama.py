import requests
import json
import time
import os

OLLAMA_URL = 'http://localhost:11434/api/generate'
MODEL_NAME = 'qwen2:0.5b'

os.environ['NO_PROXY'] = 'localhost,127.0.0.1'
os.environ.pop('HTTP_PROXY', None)
os.environ.pop('HTTPS_PROXY', None)

def test_ollama():
    prompt = "Extract the brand name from the product title below. Return ONLY the brand name.\n\nTitle: \"Confirm Monitor’s Accuracy at Your Doctor’s Office\"\nBrand:"
    
    payload = {
        "model": MODEL_NAME,
        "prompt": prompt,
        "stream": False,
        "options": {
            "temperature": 0.1
        }
    }
    
    print(f"Sending request to {OLLAMA_URL} with model {MODEL_NAME}...")
    start_time = time.time()
    try:
        response = requests.post(OLLAMA_URL, json=payload)
        response.raise_for_status()
        result = response.json()
        end_time = time.time()
        print(f"Response received in {end_time - start_time:.2f} seconds.")
        print(f"Result: {result.get('response')}")
    except Exception as e:
        print(f"Error: {e}")

if __name__ == "__main__":
    test_ollama()
