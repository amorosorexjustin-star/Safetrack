"""
SafeTrack - Common Pydantic Base Model Configuration
Enables camelCase and snake_case interop for seamless frontend integration.
"""

from typing import Generic, TypeVar, List, Optional
from pydantic import BaseModel, ConfigDict

def to_camel(string: str) -> str:
    parts = string.split("_")
    return parts[0] + "".join(word.capitalize() for word in parts[1:])

class SafeTrackBaseModel(BaseModel):
    model_config = ConfigDict(
        populate_by_name=True,
        alias_generator=to_camel,
        extra="ignore"
    )

T = TypeVar("T")

class PaginatedResponse(SafeTrackBaseModel, Generic[T]):
    items: List[T]
    total: int
    limit: int
    next_cursor: Optional[str] = None
    has_more: bool = False
