"""
Generate JWT tokens for authentication
"""
import jwt
import time
from dotenv import load_dotenv
import os

load_dotenv()

JWT_SECRET = os.getenv("JWT_SECRET", "your-super-secret-jwt-key-change-me")

def generate_token(expiry_years=1):
    """Generate a JWT token"""
    payload = {
        "sub": "selective-remote-user",
        "iat": int(time.time()),
        "exp": int(time.time()) + (expiry_years * 365 * 24 * 60 * 60)
    }
    token = jwt.encode(payload, JWT_SECRET, algorithm="HS256")
    return token

if __name__ == "__main__":
    print("\n" + "="*60)
    print("JWT Token Generator for Selective Remote Control")
    print("="*60)
    
    print(f"\nUsing JWT_SECRET from .env: {JWT_SECRET[:20]}...")
    
    token = generate_token()
    
    print(f"\nGenerated Token (valid for 1 year):")
    print(f"\n{token}\n")
    
    print("Copy this token to use in your mobile app!")
    print("="*60 + "\n")
