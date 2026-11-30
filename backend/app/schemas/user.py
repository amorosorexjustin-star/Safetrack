"""
SafeTrack - User & Session Schemas
Models student and administrative sessions matching app.js structures.
"""

from typing import Optional, List
from enum import Enum
from pydantic import Field
from app.schemas.common import SafeTrackBaseModel

class RoleType(str, Enum):
    STUDENT = "student"
    ADMIN = "admin"
    GUIDANCE = "guidance"
    PREFECT = "prefect"

class UserBase(SafeTrackBaseModel):
    student_number: str = Field(..., description="Student number or Admin email")
    student_name: str = Field(..., description="Full display name")
    role: str = Field("Student Portal", description="Display role string")
    role_type: RoleType = Field(RoleType.STUDENT, description="System role identifier")
    institute: Optional[str] = Field(None, description="College institute: ICS, IBE, ITE")
    program: Optional[str] = Field(None, description="Degree program")
    year_level: Optional[str] = Field(None, description="Year level e.g. 3rd Year")
    section: Optional[str] = Field(None, description="Class section e.g. BSIT-3A")
    email: Optional[str] = Field(None, description="Contact email")
    designation: Optional[str] = Field(None, description="Admin designation title")

class StudentLoginRequest(SafeTrackBaseModel):
    student_number: str = Field("", description="CDM Student Number (e.g. 24-30190)")
    student_id: Optional[str] = Field(None, description="Explicit Student ID alias")
    uid: Optional[str] = Field(None, description="Optional authenticated UID")
    name: Optional[str] = Field(None, description="Optional student name override")
    institute: Optional[str] = Field(None, description="Optional institute")
    email: Optional[str] = Field(None, description="Optional student email override for 2FA OTP")
    password: Optional[str] = Field(None, description="Optional student portal PIN / password")
    require_2fa: bool = Field(False, description="Whether to require two-factor authentication")

class AdminLoginRequest(SafeTrackBaseModel):
    username: str = Field(..., description="Admin email or username")
    password: str = Field(..., description="Admin access password")
    email: Optional[str] = Field(None, description="Optional admin email override for 2FA OTP")
    require_2fa: bool = Field(False, description="Whether to require two-factor authentication")

class GoogleLoginRequest(SafeTrackBaseModel):
    id_token: str = Field(..., min_length=10, description="Verified Google or Firebase ID token")
    provider: str = Field("auto", description="'firebase', 'google', or 'auto'")

class GoogleEmailLookupRequest(SafeTrackBaseModel):
    email: str = Field(..., min_length=5, description="Registered Google / Gmail email address")

class TwoFactorInitResponse(SafeTrackBaseModel):
    require_2fa: bool = True
    temp_token: str = Field(..., description="Temporary challenge token for OTP verification")
    masked_email: str = Field(..., description="Masked recipient email (e.g. j***@gmail.com)")
    user_identifier: str = Field(..., description="Student number or Admin username")
    role: str
    role_type: str
    expires_in_seconds: int = 300
    message: str = "A 6-digit verification code has been dispatched to your email."

class VerifyTwoFactorRequest(SafeTrackBaseModel):
    temp_token: str = Field(..., description="Temporary 2FA challenge token")
    otp: str = Field(..., min_length=6, max_length=6, description="6-digit numeric OTP")

class ResendTwoFactorRequest(SafeTrackBaseModel):
    temp_token: str = Field(..., description="Temporary 2FA challenge token")

class TwoFactorStatusResponse(SafeTrackBaseModel):
    success: bool
    message: str
    cooldown_remaining_seconds: Optional[int] = None

class SessionResponse(SafeTrackBaseModel):
    token: str
    role: str
    role_type: str
    user: str
    student_number: str
    student_name: str
    institute: Optional[str] = None
    email: Optional[str] = None
    designation: Optional[str] = None
    login_timestamp: int
    login_time: str

class ChangePasswordRequest(SafeTrackBaseModel):
    identifier: str = Field(..., description="Student Number or Admin username/email")
    email: Optional[str] = Field(None, description="Optional account email fallback for lookup")
    current_password: str = Field("", description="Current password or PIN (optional for first-time setup)")
    new_password: str = Field(..., min_length=6, description="New password or PIN (at least 6 characters)")

class ChangePasswordResponse(SafeTrackBaseModel):
    success: bool
    message: str

class ProfileUpdateRequest(SafeTrackBaseModel):
    identifier: str = Field(..., description="Student Number or Admin username/email")
    student_number: Optional[str] = Field(None, description="Updated CDM Student Number")
    student_name: Optional[str] = Field(None, description="Full display name")
    institute: Optional[str] = Field(None, description="College institute: ICS, IBE, ITE")
    program: Optional[str] = Field(None, description="Degree program")
    section: Optional[str] = Field(None, description="Class section or program/section label")
    email: Optional[str] = Field(None, description="Contact email address")
    phone: Optional[str] = Field(None, description="Contact phone number")
    emergency_contact_name: Optional[str] = Field(None, description="Emergency contact name")
    emergency_contact_phone: Optional[str] = Field(None, description="Emergency contact phone number")
    avatar_url: Optional[str] = Field(None, description="Optional profile photo data URL or path")

class AdminCreateUserRequest(SafeTrackBaseModel):
    student_number: str = Field(..., description="CDM Student Number or Admin email")
    student_name: str = Field(..., description="Full display name")
    role_type: RoleType = Field(RoleType.STUDENT, description="student, admin, guidance, or prefect")
    institute: Optional[str] = Field("ICS", description="College institute: ICS, IBE, ITE")
    program: Optional[str] = Field(None, description="Degree program")
    section: Optional[str] = Field(None, description="Class section")
    email: Optional[str] = Field(None, description="Contact email")
    designation: Optional[str] = Field(None, description="Optional admin designation")
    password: Optional[str] = Field("123456", min_length=6, description="Initial password / PIN (hashed before storage)")


class StudentRegisterRequest(SafeTrackBaseModel):
    student_number: str = Field(..., min_length=4, description="CDM Student Number (XX-XXXXX)")
    student_name: str = Field(..., min_length=2, description="Full student name")
    email: str = Field(..., min_length=5, description="Student Gmail / institutional email")
    password: str = Field(..., min_length=6, description="Account password (min 6 characters)")
    institute: str = Field("ICS", description="CdM Institute: ICS, IBE, ITE")
    program: Optional[str] = Field(None, description="Optional degree program")
    section: Optional[str] = Field(None, description="Optional section")
    require_2fa: bool = Field(True, description="Whether to verify email via OTP")


class AdminRegisterRequest(SafeTrackBaseModel):
    email: str = Field(..., min_length=5, description="Official Admin email address")
    student_name: str = Field(..., min_length=2, description="Admin display name")
    password: str = Field(..., min_length=6, description="Admin password (min 6 characters)")
    designation: Optional[str] = Field("OSAS Administrator", description="Admin title / office designation")
    admin_auth_code: Optional[str] = Field(None, description="Protected Admin Authorization Code")
    require_2fa: bool = Field(True, description="Whether to verify email via OTP")

class ForgotPasswordRequest(SafeTrackBaseModel):
    identifier: str = Field(..., description="Student Number, Admin username, or registered email")
    email: Optional[str] = Field(None, description="Optional Gmail fallback if none is stored on account")

class ForgotPasswordInitResponse(SafeTrackBaseModel):
    success: bool = True
    temp_token: str
    masked_email: str
    user_identifier: str
    expires_in_seconds: int = 300
    message: str

class ResetPasswordRequest(SafeTrackBaseModel):
    temp_token: str = Field(..., description="Temporary password reset token")
    otp: str = Field(..., min_length=6, max_length=6, description="6-digit OTP code")
    new_password: str = Field(..., min_length=6, description="New password or PIN (at least 6 characters)")

class UserProfileResponse(SafeTrackBaseModel):
    id: Optional[str] = None
    uid: Optional[str] = None
    student_id: Optional[str] = None
    student_number: Optional[str] = None
    student_name: Optional[str] = None
    role: Optional[str] = "Student Portal"
    role_type: Optional[str] = "student"
    institute: Optional[str] = None
    program: Optional[str] = None
    section: Optional[str] = None
    email: Optional[str] = None
    phone: Optional[str] = None
    emergency_contact_name: Optional[str] = None
    emergency_contact_phone: Optional[str] = None
    designation: Optional[str] = None
    avatar_url: Optional[str] = None
    has_password: bool = False

class UserListResponse(SafeTrackBaseModel):
    items: List[UserProfileResponse]
    total: int
