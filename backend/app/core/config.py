"""
SafeTrack - Core Application Settings
Loads configuration from .env file with pydantic-settings.
"""

from typing import List
from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict

class Settings(BaseSettings):
    PROJECT_NAME: str = "SafeTrack API"
    VERSION: str = "1.0.0"
    API_V1_STR: str = "/api/v1"
    
    # Server runtime
    FASTAPI_ENV: str = "development"
    FASTAPI_HOST: str = "127.0.0.1"
    FASTAPI_PORT: int = 8000
    
    # CORS Origins allowed to communicate with this backend
    CORS_ORIGINS: str = "http://localhost:8080,http://127.0.0.1:8080,http://localhost:5500,http://127.0.0.1:5500,http://localhost:8000,http://127.0.0.1:8000"
    
    # Firebase / Firestore
    FIREBASE_CREDENTIALS_PATH: str = "./serviceAccountKey.json"
    FIRESTORE_PROJECT_ID: str = "safetrack-e99fb"
    FIRESTORE_REGION: str = "asia-southeast1"

    # Two-Factor Authentication (2FA) & SMTP Email Settings
    ENABLE_2FA: bool = True
    SMTP_HOST: str = "smtp.gmail.com"
    SMTP_PORT: int = 587
    SMTP_USER: str = ""
    SMTP_PASSWORD: str = ""
    SMTP_FROM_NAME: str = "SafeTrack OSAS - Colegio de Montalban"
    SMTP_FROM_EMAIL: str = ""

    # Authentication & Protected Admin Registration
    AUTH_TOKEN_SECRET: str = ""
    ADMIN_REGISTRATION_CODE: str = ""

    # Google Sign-In / Firebase Web Auth (optional until configured in .env)
    GOOGLE_CLIENT_ID: str = ""
    FIREBASE_WEB_API_KEY: str = ""
    FIREBASE_AUTH_DOMAIN: str = ""
    
    model_config = SettingsConfigDict(
        env_file=str(Path(__file__).resolve().parent.parent.parent.parent / ".env"),
        env_file_encoding="utf-8",
        extra="ignore"
    )
    
    @property
    def cors_origins_list(self) -> List[str]:
        return [origin.strip() for origin in self.CORS_ORIGINS.split(",") if origin.strip()]

settings = Settings()
