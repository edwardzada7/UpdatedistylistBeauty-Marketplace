from fastapi import FastAPI, APIRouter, HTTPException, status, Query, Request, Header, BackgroundTasks
from fastapi.responses import JSONResponse
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
import os
import time as _clock  # module; plain `time` is the datetime.time class further down
import threading
from concurrent.futures import ThreadPoolExecutor
import logging
from pathlib import Path
from pydantic import BaseModel, Field, EmailStr, validator
from typing import List, Optional, Dict, Any
from booking_overlap import PAY_FOR_OTHER
import json
from datetime import datetime, date, time, timedelta, timezone
from supabase import create_client, Client
import re
import requests
import hmac
import hashlib
import uuid

# Wallet helpers - additive, safe; never mutates DB on its own
from wallet_helpers import (
    categorize_transaction,
    normalize_transaction,
    compute_wallet_balance_from_tx,
    compute_provider_earnings,
    CATEGORY_ESCROW_RELEASE,
    CATEGORY_TOPUP,
    CATEGORY_REFUND,
    CATEGORY_WITHDRAWAL,
    CATEGORY_ESCROW_HOLD,
)

# Booking reminders - lightweight in-app reminder scheduler
from booking_reminders import scan_and_create_reminders
import booking_lifecycle
from contact_guard import enforce_no_contact_sharing

# No-show automation helpers
from no_show_helpers import (
    finalize_expired_no_shows,
    grace_period_minutes,
    compute_deadline,
    STATUS_NO_SHOW_PENDING,
    STATUS_USER_NO_SHOW,
    STATUS_PROVIDER_NO_SHOW,
    STATUS_DISPUTED,
    ELIGIBLE_REPORT_STATUSES,
    ROLE_CUSTOMER,
    ROLE_PROVIDER,
)

from consultation_routes import register_consultation_routes, send_shared_chat_message, _assert_not_blocked


ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

# Currency symbol for Nigeria
CURRENCY = "₦"

# Supabase connection
supabase_url = os.environ['SUPABASE_URL']
supabase_key = os.environ['SUPABASE_SERVICE_ROLE_KEY']
supabase: Client = create_client(supabase_url, supabase_key)
try:
    from db_retry import install as _install_db_retry
    _install_db_retry()
except Exception as _e:  # noqa: BLE001
    logging.warning("db_retry unavailable: %s", _e)

# Create the main app without a prefix
# Error reporting: set SENTRY_DSN on Railway to turn it on. Personal data is not sent.
try:
    _sentry_dsn = os.environ.get("SENTRY_DSN", "").strip()
    if _sentry_dsn:
        import sentry_sdk
        sentry_sdk.init(
            dsn=_sentry_dsn,
            environment=os.environ.get("SENTRY_ENV", "production"),
            traces_sample_rate=float(os.environ.get("SENTRY_TRACES", "0")),
            send_default_pii=False,
        )
except Exception as _e:  # noqa: BLE001 - monitoring must never stop the API from starting
    logging.warning("Sentry not started: %s", _e)

app = FastAPI(title="Beauty Stylist Marketplace API", version="1.0.0")

# Create a router with the /api prefix
api_router = APIRouter(prefix="/api")


# ==================== MODELS ====================

# User Models
class UserCreate(BaseModel):
    auth_id: str
    name: str
    email: EmailStr
    phone: Optional[str] = None
    role: str = "customer"  # customer or stylist
    phone_verified: bool = False
    # Phase 1.9 - Privacy & Identity fields
    country: Optional[str] = None
    city: Optional[str] = None
    gender: Optional[str] = None  # male, female, other, prefer_not_to_say
    # Phase 5 - Account type (individual or business)
    account_type: Optional[str] = "individual"

class UserUpdate(BaseModel):
    name: Optional[str] = None
    # Note: email is NOT included - it's read-only from auth
    phone: Optional[str] = None
    phone_verified: Optional[bool] = None
    # Phase 1.9 - Privacy & Identity fields
    country: Optional[str] = None
    city: Optional[str] = None
    gender: Optional[str] = None
    # Structured location (phase34)
    country_code: Optional[str] = None
    region: Optional[str] = None
    area_id: Optional[int] = None
    location_address: Optional[str] = None
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    profile_image_url: Optional[str] = None

class UserResponse(BaseModel):
    id: int
    auth_id: str
    name: str
    email: str
    phone: Optional[str]
    role: str
    phone_verified: Optional[bool] = False
    profile_completed: Optional[bool] = False
    # Phase 1.9 - Privacy & Identity fields
    country: Optional[str] = None
    city: Optional[str] = None
    gender: Optional[str] = None
    # Phase 5 - Account type
    account_type: Optional[str] = "individual"
    # Saved location / photo. Without these the response model dropped them, so a provider
    # never saw the customer's location on a booking.
    location_address: Optional[str] = None
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    profile_image_url: Optional[str] = None
    is_verified: Optional[bool] = None
    country_code: Optional[str] = None
    region: Optional[str] = None
    area_id: Optional[int] = None
    currency: Optional[str] = None

# Stylist Models
class StylistCreate(BaseModel):
    user_id: int  # Foreign key to users.id (also serves as primary key)
    hourly_rate: float
    is_verified: bool = False
    is_premium: bool = False
    bio: Optional[str] = None
    location: Optional[str] = None
    # Phase 1.9 - Provider Type
    provider_type: Optional[str] = "individual"  # individual or business
    business_name: Optional[str] = None

class StylistUpdate(BaseModel):
    hourly_rate: Optional[float] = None
    is_verified: Optional[bool] = None
    is_premium: Optional[bool] = None
    bio: Optional[str] = None
    location: Optional[str] = None
    # Phase 1.9 - Provider Type
    provider_type: Optional[str] = None
    business_name: Optional[str] = None
    # Home-service range (phase34)
    travel_radius_km: Optional[float] = None
    travel_fee_per_km: Optional[float] = None
    profile_image_url: Optional[str] = None

class StylistResponse(BaseModel):
    user_id: int  # Primary key
    hourly_rate: float
    is_verified: bool
    is_premium: bool
    bio: Optional[str] = None
    location: Optional[str] = None
    rating: Optional[float] = 0.0
    # Phase 1.9 - Provider Type
    provider_type: Optional[str] = "individual"
    business_name: Optional[str] = None
    # Populated from join with users table
    user_name: Optional[str] = None
    user_email: Optional[str] = None
    # Phase 6 - exposed for KYC-based "Verified Individual / Business" badge
    auth_id: Optional[str] = None
    account_type: Optional[str] = None
    travel_radius_km: Optional[float] = None
    travel_fee_per_km: Optional[float] = None
    kyc_status: Optional[str] = None

# Wallet Models
class WalletCreate(BaseModel):
    user_auth_id: str  # Foreign key to users.auth_id
    balance: float = 0.0

class WalletUpdate(BaseModel):
    balance: Optional[float] = None

class WalletResponse(BaseModel):
    id: int
    user_auth_id: str
    balance: float


# Payment Models (Phase 2.2 - Paystack Integration)
class PaymentInitRequest(BaseModel):
    amount: float  # Amount in Naira
    email: EmailStr
    purpose: str  # "wallet_topup" or "booking_escrow"
    booking_id: Optional[int] = None

class PaymentVerifyResponse(BaseModel):
    status: str
    message: str
    reference: Optional[str] = None
    amount: Optional[float] = None


# ==================== SHOP ORDER / REVIEW / STATUS MODELS ====================

class ShopReviewCreate(BaseModel):
    rating: int = Field(..., ge=1, le=5, description="Rating from 1 to 5")
    comment: Optional[str] = None

class ShopReviewUpdate(BaseModel):
    rating: Optional[int] = Field(None, ge=1, le=5, description="Rating from 1 to 5")
    comment: Optional[str] = None

from shop_bundle_routes import BundleLine


class ShopOrderItem(BaseModel):
    product_id: int
    quantity: int = Field(..., ge=1)
    listing_id: Optional[int] = None

class ShopOrderCreate(BaseModel):
    customer_auth_id: str
    items: List[ShopOrderItem] = []
    bundles: List[BundleLine] = []
    shipping_address: Optional[str] = None
    note: Optional[str] = None

class ShopOrderUpdate(BaseModel):
    status: Optional[str] = None
    shipping_address: Optional[str] = None
    payment_reference: Optional[str] = None
    note: Optional[str] = None
    refund_reason: Optional[str] = Field(None, max_length=300)
    decline_refund: Optional[bool] = None
    decline_reason: Optional[str] = Field(None, max_length=300)
    refund_evidence_urls: Optional[List[str]] = None
    refund_transfer_ref: Optional[str] = Field(None, max_length=120)
    escalate_refund: Optional[bool] = None
    escalation_note: Optional[str] = Field(None, max_length=500)

class ShopPaystackInitRequest(BaseModel):
    amount: float
    email: EmailStr
    order_id: int
    callback_url: Optional[str] = None

class StatusCreateRequest(BaseModel):
    status: str = Field(..., min_length=1)
    message: Optional[str] = None
    meta: Optional[Dict[str, Any]] = None

class ChatMessageCreate(BaseModel):
    auth_id: str
    booking_id: Optional[int] = None
    conversation_id: Optional[int] = None
    message: str = Field(..., min_length=1, max_length=2000)
    message_type: str = "text"
    location_data: Optional[Dict[str, Any]] = None
    invoice_data: Optional[Dict[str, Any]] = None
    recommendation_data: Optional[Dict[str, Any]] = None


class FeedCommentCreate(BaseModel):
    content: str = Field(..., min_length=1, max_length=2000)


class NotificationTokenCreate(BaseModel):
    auth_id: str = Field(..., min_length=1)
    token: str = Field(..., min_length=1, max_length=4096)
    platform: Optional[str] = None
    device_id: Optional[str] = None


# ==================== WITHDRAWAL REQUEST MODELS (Phase A) ====================

class WithdrawalRequestCreate(BaseModel):
    amount: float = Field(..., gt=0, description="Amount to withdraw (must be positive)")
    bank_name: str = Field(..., min_length=2, description="Bank name")
    account_name: str = Field(..., min_length=2, description="Account holder name")
    account_number: str = Field(..., min_length=10, max_length=10, description="10-digit account number")
    note: Optional[str] = None

class WithdrawalRequestResponse(BaseModel):
    id: int
    provider_auth_id: str
    amount: float
    currency: str = "NGN"
    bank_name: str
    account_name: str
    account_number: str
    status: str
    note: Optional[str] = None
    created_at: str
    updated_at: Optional[str] = None

class AdminWithdrawalAction(BaseModel):
    action: str = Field(..., pattern="^(approve|reject)$", description="Action: 'approve' or 'reject'")
    note: Optional[str] = None


# Provider Services Models (Phase 1.3 - Enhanced)
class ProviderServiceCreate(BaseModel):
    provider_id: int  # user_id from stylists table
    sub_service_id: str  # Sub-service identifier (e.g., "haircut", "box-braids")
    sub_service_name: str  # Display name
    service_id: str  # Parent service ID (e.g., "barbers")
    category_id: str  # Category ID (e.g., "beauty-grooming")
    price: float = 0.0
    duration_minutes: int = 60
    description: Optional[str] = None
    in_store: bool = True
    home_service: bool = False
    travel_service: bool = False
    is_active: bool = True

class ProviderServiceUpdate(BaseModel):
    price: Optional[float] = None
    duration_minutes: Optional[int] = None
    description: Optional[str] = None
    in_store: Optional[bool] = None
    home_service: Optional[bool] = None
    travel_service: Optional[bool] = None
    is_active: Optional[bool] = None

class ProviderServiceResponse(BaseModel):
    id: int
    provider_id: int
    sub_service_id: str
    sub_service_name: str
    service_id: str
    category_id: str
    price: float
    duration_minutes: int
    description: Optional[str] = None
    in_store: bool
    home_service: bool
    travel_service: bool
    is_active: bool

# Bulk service toggle request
class ServiceToggleRequest(BaseModel):
    sub_service_id: str
    sub_service_name: str
    service_id: str
    category_id: str
    is_active: bool
    price: float = 0.0
    duration_minutes: int = 60
    description: Optional[str] = None
    in_store: bool = True
    home_service: bool = False
    travel_service: bool = False

class BulkServiceToggleRequest(BaseModel):
    services: List[ServiceToggleRequest]


# ==================== AVAILABILITY MODELS (Phase 2.0) ====================

class WeeklyAvailability(BaseModel):
    day_of_week: int = Field(..., ge=0, le=6, description="0=Sunday, 6=Saturday")
    is_active: bool = True  # Column is named is_active in Supabase
    start_time: Optional[str] = None  # "HH:MM" format
    end_time: Optional[str] = None    # "HH:MM" format
    
    @validator('start_time', 'end_time', pre=True)
    def validate_time_format(cls, v):
        if v is None:
            return v
        if not re.match(r'^([01]?[0-9]|2[0-3]):[0-5][0-9]$', v):
            raise ValueError('Time must be in HH:MM format')
        return v

class WeeklyAvailabilityRequest(BaseModel):
    weekly: List[WeeklyAvailability]

class AvailabilityException(BaseModel):
    date: str  # "YYYY-MM-DD" format
    is_unavailable: bool = True  # If true, whole day off; if false, custom hours
    start_time: Optional[str] = None  # Override start time
    end_time: Optional[str] = None    # Override end time
    note: Optional[str] = None
    
    @validator('date', pre=True)
    def validate_date_format(cls, v):
        try:
            datetime.strptime(v, '%Y-%m-%d')
        except ValueError:
            raise ValueError('Date must be in YYYY-MM-DD format')
        return v
    
    @validator('start_time', 'end_time', pre=True)
    def validate_time_format(cls, v):
        if v is None:
            return v
        if not re.match(r'^([01]?[0-9]|2[0-3]):[0-5][0-9]$', v):
            raise ValueError('Time must be in HH:MM format')
        return v

class ExceptionsRequest(BaseModel):
    exceptions: List[AvailabilityException]

class BookingRules(BaseModel):
    max_sessions_per_day: int = Field(default=6, ge=1, le=20)
    min_notice_minutes: int = Field(default=0, ge=0)
    slot_step_minutes: int = Field(default=30)
    
    @validator('slot_step_minutes')
    def validate_slot_step(cls, v):
        if v not in [10, 15, 20, 30, 60]:
            raise ValueError('slot_step_minutes must be one of: 10, 15, 20, 30, 60')
        return v

class AvailabilityResponse(BaseModel):
    weekly: List[Dict[str, Any]]
    exceptions: List[Dict[str, Any]]
    rules: Dict[str, Any]

class AvailableSlotsResponse(BaseModel):
    date: str
    slots: List[str]
    timezone: str = "UTC"


# ==================== DATABASE CONNECTION TEST ====================

@api_router.get("/test-connection")
def test_connection():
    """Test database connection to Supabase"""
    try:
        response = supabase.table("users").select("count", count="exact").limit(0).execute()
        return {
            "status": "connected",
            "message": "Successfully connected to Supabase",
            "database": "PostgreSQL",
            "url": supabase_url
        }
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Database connection failed: {str(e)}"
        )


@api_router.post("/init-provider-services-table")
def init_provider_services_table():
    """Initialize provider_services table if it doesn't exist"""
    import requests
    
    # SQL to create the provider_services table
    sql = """
    CREATE TABLE IF NOT EXISTS provider_services (
        id SERIAL PRIMARY KEY,
        provider_id INTEGER NOT NULL,
        service_id VARCHAR(100) NOT NULL,
        service_name VARCHAR(255) NOT NULL,
        price DECIMAL(10, 2) DEFAULT 0.00,
        duration INTEGER DEFAULT 60,
        enabled BOOLEAN DEFAULT true,
        consultation_required BOOLEAN DEFAULT false,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        UNIQUE(provider_id, service_id)
    );
    
    CREATE INDEX IF NOT EXISTS idx_provider_services_provider_id ON provider_services(provider_id);
    CREATE INDEX IF NOT EXISTS idx_provider_services_enabled ON provider_services(enabled);
    """
    
    try:
        # Use Supabase SQL API
        headers = {
            "apikey": supabase_key,
            "Authorization": f"Bearer {supabase_key}",
            "Content-Type": "application/json",
            "Prefer": "return=representation"
        }
        
        # Execute SQL via Supabase REST API
        response = requests.post(
            f"{supabase_url}/rest/v1/rpc/exec_sql",
            headers=headers,
            json={"query": sql}
        )
        
        if response.status_code == 404:
            # RPC function doesn't exist, try direct table check
            return {
                "status": "manual_required",
                "message": "Please run the SQL script manually in Supabase SQL Editor",
                "sql": sql
            }
        
        return {
            "status": "success",
            "message": "Provider services table initialized"
        }
    except Exception as e:
        return {
            "status": "error",
            "message": str(e),
            "sql": sql
        }


# ==================== USERS ENDPOINTS ====================

@api_router.post("/users", response_model=UserResponse, status_code=status.HTTP_201_CREATED)
def create_user(user_data: UserCreate):
    """Create a new user"""
    try:
        # Check if user with auth_id already exists
        existing = supabase.table("users").select("*").eq("auth_id", user_data.auth_id).execute()
        if existing.data:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="User with this auth_id already exists"
            )
        
        # Create user
        user_dict = {
            "auth_id": user_data.auth_id,
            "name": user_data.name,
            "email": user_data.email,
            "phone": user_data.phone,
            "role": user_data.role,
            # Phase 5 - persist account_type (column added by phase5 migration)
            "account_type": user_data.account_type or "individual",
        }
        
        response = supabase.table("users").insert(user_dict).execute()
        try:
            _welcome_new_user(response.data[0])
        except Exception as _we:  # noqa: BLE001 - a welcome message must never block sign-up
            logging.warning("welcome message skipped: %s", _we)
        return response.data[0]
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to create user: {str(e)}"
        )


def _welcome_new_user(row: dict) -> None:
    """Welcome email, in-app message and push for a brand-new account.

    The account row is only created after the person has confirmed their email code and signed in, so this
    runs once, after sign-up validation. The push goes ~45 seconds later so the phone has time to register
    its notification token after the first sign-in."""
    import threading
    auth_id = row.get("auth_id")
    first = (row.get("name") or "there").strip().split(" ")[0] or "there"
    provider = str(row.get("role") or "").lower() in ("provider", "stylist")
    title = f"Welcome to iStylist, {first}!"
    if provider:
        message = ("Your account is ready. Complete your profile, add your services and availability, and verify your "
                   "identity (KYC) to start receiving bookings.")
        tips = ["Add your services and prices", "Set your working hours", "Upload your portfolio photos", "Complete KYC verification"]
    else:
        message = ("Your account is ready. Book beauty, lifestyle and event services, shop products and pay safely: "
                   "your money is held until your service is done.")
        tips = ["Search or ask AI for a service near you", "Book and pay safely in the app", "Save your favourite providers", "Add an emergency contact for your safety"]
    if auth_id:
        try:
            supabase.table("notifications").insert({
                "auth_id": auth_id, "type": "welcome", "title": title, "message": message, "read": False,
                "created_at": datetime.now(timezone.utc).isoformat()}).execute()
        except Exception as exc:  # noqa: BLE001
            logging.warning("welcome in-app notification failed: %s", exc)

        def _push_later():
            try:
                from push_and_public import send_push_sync
                send_push_sync(auth_id, title, message, {"type": "welcome"})
            except Exception as exc:  # noqa: BLE001
                logging.warning("welcome push failed: %s", exc)
        t = threading.Timer(45.0, _push_later)
        t.daemon = True
        t.start()
    to = (row.get("email") or "").strip()
    if to:
        try:
            from email_service import send_email
            items = "".join(f"<li>{x}</li>" for x in tips)
            html = (f"<p>Hi {first},</p><p>{message}</p><p>A good way to start:</p><ul>{items}</ul>"
                    "<p>Need help? Reply to this email or write to support@istylist.online.</p><p>The iStylist team</p>")
            text = f"Hi {first},\n\n{message}\n\nA good way to start:\n- " + "\n- ".join(tips) + "\n\nNeed help? support@istylist.online\n\nThe iStylist team"
            send_email(to, title, html, text, idempotency_key=f"welcome-{auth_id}")
        except Exception as exc:  # noqa: BLE001
            logging.warning("welcome email failed: %s", exc)

@api_router.get("/users", response_model=List[UserResponse])
def get_all_users():
    """Get all users"""
    try:
        response = supabase.table("users").select("*").execute()
        return response.data
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to fetch users: {str(e)}"
        )

_PUBLIC_USER_FIELDS = ("id", "auth_id", "name", "role", "account_type", "profile_image_url", "is_verified", "country_code", "city")


def _user_view(row: dict, request: Request):
    """Full record for the owner or an admin; only public fields for anyone else."""
    st = getattr(request, "state", None)
    if getattr(st, "is_admin", False) or (getattr(st, "auth_uid", None) and getattr(st, "auth_uid", None) == row.get("auth_id")):
        return row
    return JSONResponse(status_code=200, content={k: row.get(k) for k in _PUBLIC_USER_FIELDS})


@api_router.get("/users/{user_id}")
def get_user(user_id: int, request: Request):
    """Get a specific user by ID (private details only for the owner or an admin)"""
    try:
        response = supabase.table("users").select("*").eq("id", user_id).execute()
        if not response.data:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="User not found"
            )
        return _user_view(response.data[0], request)
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to fetch user: {str(e)}"
        )

@api_router.get("/users/by-auth/{auth_id}")
def get_user_by_auth_id(auth_id: str, request: Request):
    """Get a user by auth_id"""
    logging.info("[route-entered] GET /api/users/by-auth/{auth_id} auth_id=%s", auth_id)
    try:
        response = supabase.table("users").select("*").eq("auth_id", auth_id).execute()
        if not response.data:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="User not found"
            )
        user_row = response.data[0]
        # Phase 6 - reject soft-deleted accounts with HTTP 410 Gone so the
        # frontend AuthContext can force sign-out cleanly.
        if user_row.get("is_deleted") is True:
            raise HTTPException(
                status_code=status.HTTP_410_GONE,
                detail="Account has been deleted."
            )
        return _user_view(user_row, request)
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to fetch user: {str(e)}"
        )

@api_router.put("/users/{user_id}", response_model=UserResponse)
def update_user(user_id: int, user_update: UserUpdate):
    """Update a user"""
    try:
        existing = supabase.table("users").select("*").eq("id", user_id).execute()
        if not existing.data:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="User not found"
            )
        
        update_data = user_update.model_dump(exclude_unset=True)
        if not update_data:
            return existing.data[0]

        # Area is locked while there is an open booking: cancel it first, then move.
        new_area = update_data.get("area_id")
        old_area = existing.data[0].get("area_id")
        if new_area is not None and old_area is not None and int(new_area) != int(old_area):
            me_auth = existing.data[0].get("auth_id")
            if me_auth:
                open_states = ["pending_payment", "pending", "confirmed"]
                as_customer = supabase.table("bookings").select("id").eq("customer_auth_id", me_auth).in_("status", open_states).limit(1).execute().data
                as_provider = supabase.table("bookings").select("id").eq("provider_id", me_auth).in_("status", open_states).limit(1).execute().data
                if as_customer or as_provider:
                    raise HTTPException(
                        status_code=status.HTTP_409_CONFLICT,
                        detail="You have an active booking, so your area can't be changed. Cancel or complete your bookings first, then change your area.",
                    )
        
        # Phase 1.9: Filter out fields that might not exist in DB yet
        # This provides graceful fallback if migration hasn't been run
        existing_fields = set(existing.data[0].keys())
        safe_update_data = {k: v for k, v in update_data.items() if k in existing_fields or k in ['name', 'phone', 'phone_verified']}
        
        # Log if we're skipping any fields
        skipped_fields = set(update_data.keys()) - set(safe_update_data.keys())
        if skipped_fields:
            logging.warning(f"Skipping fields not in DB: {skipped_fields}")
        
        if not safe_update_data:
            return existing.data[0]
        
        response = supabase.table("users").update(safe_update_data).eq("id", user_id).execute()
        return response.data[0]
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to update user: {str(e)}"
        )

@api_router.delete("/users/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_user(user_id: int):
    """Delete a user"""
    try:
        existing = supabase.table("users").select("*").eq("id", user_id).execute()
        if not existing.data:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="User not found"
            )
        
        supabase.table("users").delete().eq("id", user_id).execute()
        return None
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to delete user: {str(e)}"
        )


# ==================== PHASE 6 - ACCOUNT DELETION ==========================

class DeleteAccountRequest(BaseModel):
    auth_id: str
    confirmation_phrase: str

DELETE_ACCOUNT_PHRASE = "DELETE MY ACCOUNT"


@api_router.post("/users/delete-account")
async def delete_my_account(payload: DeleteAccountRequest):
    """
    Phase 6 - Soft-delete the calling user's account.

    Requirements (frontend MUST satisfy before calling this):
      - User has re-authenticated with their password (Supabase signInWithPassword)
      - User typed the exact phrase 'DELETE MY ACCOUNT'

    Effect:
      - users.is_deleted = TRUE, users.deleted_at = now()
      - If user is a provider, stylists.is_verified is left untouched but the
        is_deleted flag on users will hide them from /api/stylists.
      - Bookings, wallet, withdrawals, and audit history are PRESERVED.
    """
    # 1) Validate confirmation phrase (case-sensitive)
    if (payload.confirmation_phrase or "").strip() != DELETE_ACCOUNT_PHRASE:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Confirmation phrase must exactly match: '{DELETE_ACCOUNT_PHRASE}'"
        )

    # 2) Locate user
    res = supabase.table("users").select("*").eq("auth_id", payload.auth_id).execute()
    if not res.data:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User not found"
        )
    user_row = res.data[0]
    if user_row.get("is_deleted") is True:
        return {
            "ok": True,
            "already_deleted": True,
            "deleted_at": user_row.get("deleted_at"),
        }

    # 2b) Nothing may be owed to or by this account
    from account_deletion import deletion_blockers, blocked_error, cleanup_after_delete
    _blockers = deletion_blockers(supabase, payload.auth_id)
    if _blockers:
        raise blocked_error(_blockers)

    # 3) Soft-delete: try the full payload first; fall back if migration
    # hasn't been applied so the endpoint still returns a sane error.
    update_payload = {
        "is_deleted": True,
        "deleted_at": datetime.now(timezone.utc).isoformat(),
    }
    try:
        supabase.table("users").update(update_payload).eq("auth_id", payload.auth_id).execute()
    except Exception as e:
        msg = str(e).lower()
        if "is_deleted" in msg or "deleted_at" in msg or "column" in msg:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Account deletion not provisioned. Apply phase6_account_deletion.sql migration."
            )
        logging.error(f"[delete-account] update failed: {e}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to delete account: {e}"
        )

    cleanup_after_delete(supabase, payload.auth_id, user_row.get("id"))
    logging.info(f"[delete-account] soft-deleted user auth_id={payload.auth_id}")
    return {
        "ok": True,
        "auth_id": payload.auth_id,
        "deleted_at": update_payload["deleted_at"],
        "message": "Account deleted successfully.",
    }


@api_router.delete("/users/delete-account")
async def delete_my_account_compatibility(payload: DeleteAccountRequest):
    """Compatibility method that preserves the existing soft-delete logic."""
    return await delete_my_account(payload)


@api_router.delete("/users/by-auth/{auth_id}")
def delete_user_by_auth_id(auth_id: str):
    """Delete the account the mobile app asks for (App Store 5.1.1(v)).

    Soft-deletes the users row (bookings, wallet and audit history are kept),
    scrubs personal details when the schema allows it, and removes the Supabase
    login so the person can no longer sign in.
    """
    res = supabase.table("users").select("*").eq("auth_id", auth_id).execute()
    if not res.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")
    user_row = res.data[0]
    from account_deletion import deletion_blockers, blocked_error, cleanup_after_delete
    if user_row.get("is_deleted") is not True:
        _blockers = deletion_blockers(supabase, auth_id)
        if _blockers:
            raise blocked_error(_blockers)
    deleted_at = datetime.now(timezone.utc).isoformat()
    try:
        supabase.table("users").update({"is_deleted": True, "deleted_at": deleted_at}).eq("auth_id", auth_id).execute()
    except Exception as e:
        msg = str(e).lower()
        if "is_deleted" in msg or "deleted_at" in msg or "column" in msg:
            raise HTTPException(status_code=503, detail="Account deletion not provisioned. Apply phase6_account_deletion.sql migration.")
        logging.error(f"[delete-by-auth] update failed: {e}")
        raise HTTPException(status_code=500, detail="Failed to delete account")
    cleanup_after_delete(supabase, auth_id, user_row.get("id"))
    # Best-effort scrub of personal details (columns/constraints may differ).
    try:
        supabase.table("users").update({
            "name": "Deleted user",
            "email": f"deleted-{user_row.get('id')}@deleted.invalid",
            "phone": None,
        }).eq("auth_id", auth_id).execute()
    except Exception as e:
        logging.warning(f"[delete-by-auth] scrub skipped: {e}")
    try:
        supabase.auth.admin.delete_user(auth_id)
    except Exception as e:
        msg = str(e).lower()
        if "not found" not in msg and "404" not in msg:
            logging.error(f"[delete-by-auth] auth delete failed: {e}")
            raise HTTPException(status_code=502, detail="Account deactivated but sign-in removal failed. Please try again.")
    return {"ok": True, "auth_id": auth_id, "deleted_at": deleted_at}


@api_router.get("/admin/users/deleted")
def admin_list_deleted_users(
    limit: int = 100,
    offset: int = 0,
    x_admin_key: Optional[str] = Header(None, alias="X-ADMIN-KEY"),
):
    """Phase 6 - Admin-only list of soft-deleted users."""
    admin_dash_key = os.environ.get("ADMIN_DASH_KEY", "")
    if not x_admin_key or x_admin_key != admin_dash_key:
        raise HTTPException(status_code=401, detail="Invalid or missing admin key")
    try:
        q = supabase.table("users").select(
            "id, auth_id, name, email, role, account_type, is_deleted, deleted_at, created_at",
            count="exact",
        ).eq("is_deleted", True).order("deleted_at", desc=True).range(offset, offset + limit - 1)
        res = q.execute()
        return {
            "users": res.data or [],
            "total": res.count or 0,
            "limit": limit,
            "offset": offset,
        }
    except Exception as e:
        msg = str(e).lower()
        # Phase 6 hotfix - only treat as a phase6 provisioning problem when the
        # actual phase6 columns are missing. A generic "column X does not exist"
        # for unrelated columns (e.g., users.created_at) should NOT be blamed
        # on phase6 — surface the real error instead so we can fix it cleanly.
        if "is_deleted" in msg or "deleted_at" in msg:
            raise HTTPException(
                status_code=503,
                detail="Soft-delete column not provisioned. Apply phase6_account_deletion.sql migration."
            )
        logging.error(f"[admin/users/deleted] failed: {e}")
        raise HTTPException(status_code=500, detail=str(e))


# ==================== STYLISTS ENDPOINTS ====================

@api_router.post("/stylists", response_model=StylistResponse, status_code=status.HTTP_201_CREATED)
def create_stylist(stylist_data: StylistCreate):
    """Create a new stylist profile"""
    try:
        # Verify user exists
        user = supabase.table("users").select("*").eq("id", stylist_data.user_id).execute()
        if not user.data:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="User not found with this user_id"
            )
        
        # Check if stylist already exists for this user
        existing = supabase.table("stylists").select("*").eq("user_id", stylist_data.user_id).execute()
        if existing.data:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Stylist profile already exists for this user"
            )
        
        if getattr(stylist_data, "business_name", None):
            assert_business_name_free(stylist_data.business_name)

        stylist_dict = {
            "user_id": stylist_data.user_id,
            "hourly_rate": stylist_data.hourly_rate,
            "is_verified": stylist_data.is_verified,
            "is_premium": stylist_data.is_premium
        }
        
        response = supabase.table("stylists").insert(stylist_dict).execute()
        return response.data[0]
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to create stylist: {str(e)}"
        )

@api_router.get("/stylists", response_model=List[StylistResponse])
def get_all_stylists(
    verified_only: bool = False,
    premium_only: bool = False,
    sort_by: str = "hourly_rate"  # hourly_rate, verified, premium
):
    """Get all stylists with optional filtering and sorting"""
    logging.info("[route-entered] GET /api/stylists verified_only=%s premium_only=%s sort_by=%s", verified_only, premium_only, sort_by)
    try:
        # Build query - use specific relationship name to avoid ambiguity.
        # Phase 6: include auth_id + account_type + is_deleted so we can
        # filter soft-deleted accounts and surface the KYC-verified badge.
        query = supabase.table("stylists").select(
            "*, users!stylists_user_id_fkey(auth_id, name, email, account_type, is_deleted)"
        )
        
        if verified_only:
            query = query.eq("is_verified", True)
        if premium_only:
            query = query.eq("is_premium", True)
        
        # Execute query
        response = query.execute()
        
        # Phase 6 - bulk-fetch KYC statuses keyed by auth_id (graceful fallback)
        provider_auth_ids = [
            it.get("users", {}).get("auth_id")
            for it in (response.data or [])
            if it.get("users") and it["users"].get("auth_id")
        ]
        kyc_status_by_auth: Dict[str, str] = {}
        if provider_auth_ids:
            try:
                kyc_res = supabase.table("kyc_submissions").select("user_auth_id,status").in_(
                    "user_auth_id", provider_auth_ids
                ).execute()
                for row in (kyc_res.data or []):
                    kyc_status_by_auth[row["user_auth_id"]] = row.get("status") or "not_submitted"
            except Exception as kyc_err:
                logging.warning(f"[stylists] kyc bulk fetch failed (non-fatal): {kyc_err}")
        
        # Format response to include user data
        stylists = []
        for item in response.data:
            user_join = item.get("users") or {}
            # Phase 6 - skip soft-deleted users from public marketplace
            if user_join.get("is_deleted") is True:
                continue
            auth_id = user_join.get("auth_id")
            stylist = {
                "user_id": item["user_id"],
                "hourly_rate": item["hourly_rate"],
                "is_verified": item["is_verified"],
                "is_premium": item["is_premium"],
                "bio": item.get("bio"),
                "location": item.get("location"),
                "rating": item.get("rating", 0.0),
                # Phase 1.9 - Provider Type
                "provider_type": item.get("provider_type", "individual"),
                "business_name": item.get("business_name"),
                "workspace_photos": [i.get("url") for i in (item.get("workspace_images") or [])[:4] if isinstance(i, dict) and i.get("url")] if (item.get("provider_type") == "business" or user_join.get("account_type") == "business") else [],
                "user_name": user_join.get("name"),
                "user_email": user_join.get("email"),
                # Phase 6 - account type + KYC for badges
                "auth_id": auth_id,
                "account_type": user_join.get("account_type"),
                "kyc_status": kyc_status_by_auth.get(auth_id, "not_submitted"),
            }
            stylists.append(stylist)
        
        # Sort results
        if sort_by == "hourly_rate":
            stylists.sort(key=lambda x: x["hourly_rate"])
        elif sort_by == "verified":
            stylists.sort(key=lambda x: (not x["is_verified"], x["hourly_rate"]))
        elif sort_by == "premium":
            stylists.sort(key=lambda x: (not x["is_premium"], not x["is_verified"], x["hourly_rate"]))
        
        return stylists
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to fetch stylists: {str(e)}"
        )

@api_router.get("/stylists/{user_id}", response_model=StylistResponse)
async def get_stylist(user_id: int):
    """Get a specific stylist by user_id"""
    try:
        response = supabase.table("stylists").select(
            "*, users!stylists_user_id_fkey(auth_id, name, email, account_type, is_deleted)"
        ).eq("user_id", user_id).execute()
        if not response.data:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Stylist not found"
            )
        
        item = response.data[0]
        user_join = item.get("users") or {}
        # Phase 6 - hide soft-deleted providers from marketplace
        if user_join.get("is_deleted") is True:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Stylist not found"
            )
        auth_id = user_join.get("auth_id")
        # Phase 6 - look up KYC status for badge rendering (graceful fallback)
        kyc_status = "not_submitted"
        if auth_id:
            try:
                kyc_res = supabase.table("kyc_submissions").select("status").eq(
                    "user_auth_id", auth_id
                ).limit(1).execute()
                if kyc_res.data:
                    kyc_status = kyc_res.data[0].get("status") or "not_submitted"
            except Exception as kyc_err:
                logging.warning(f"[stylist] kyc lookup failed (non-fatal): {kyc_err}")
        return {
            "user_id": item["user_id"],
            "hourly_rate": item["hourly_rate"],
            "is_verified": item["is_verified"],
            "is_premium": item["is_premium"],
            "bio": item.get("bio"),
            "location": item.get("location"),
            "rating": item.get("rating", 0.0),
            # Phase 1.9 - Provider Type
            "provider_type": item.get("provider_type", "individual"),
            "business_name": item.get("business_name"),
            "workspace_photos": [i.get("url") for i in (item.get("workspace_images") or [])[:4] if isinstance(i, dict) and i.get("url")] if (item.get("provider_type") == "business" or user_join.get("account_type") == "business") else [],
            "user_name": user_join.get("name"),
            "user_email": user_join.get("email"),
            # Phase 6 - badge inputs
            "auth_id": auth_id,
            "account_type": user_join.get("account_type"),
            "kyc_status": kyc_status,
        }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to fetch stylist: {str(e)}"
        )

@api_router.get("/stylists/by-user/{user_id}", response_model=StylistResponse)
async def get_stylist_by_user_id(user_id: int):
    """Get stylist profile by user_id (alias for consistency)"""
    return await get_stylist(user_id)

@api_router.get("/stylists/by-auth/{auth_id}", response_model=StylistResponse)
async def get_stylist_by_auth_id(auth_id: str):
    """Compatibility lookup for clients that identify providers by Supabase auth UUID."""
    user = supabase.table("users").select("id").eq("auth_id", auth_id).limit(1).execute()
    if not user.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Stylist not found")
    return await get_stylist(user.data[0]["id"])

def _norm_name(value) -> str:
    """'Glow & Co.' and 'glow co' count as the same name."""
    import re as _re
    return _re.sub(r"[^a-z0-9]", "", str(value or "").lower())


def assert_business_name_free(name, exclude_user_id=None):
    """409 when another provider already uses this business / shop name."""
    key = _norm_name(name)
    if not key:
        return
    rows = supabase.table("stylists").select("user_id, business_name").not_.is_("business_name", "null").execute().data or []
    for r in rows:
        if r.get("user_id") != exclude_user_id and _norm_name(r.get("business_name")) == key:
            raise HTTPException(status_code=409, detail="That business name is already taken. Please choose a different one.")


@api_router.get("/providers/business-name-available")
def business_name_available(name: str = Query(..., min_length=1, max_length=120), exclude_user_id: Optional[int] = None):
    """Sign-up / edit screens ask this before saving. Public: it only answers yes or no."""
    try:
        assert_business_name_free(name, exclude_user_id=exclude_user_id)
        return {"available": True}
    except HTTPException:
        return {"available": False}


@api_router.put("/stylists/{user_id}", response_model=StylistResponse)
def update_stylist(user_id: int, stylist_update: StylistUpdate):
    """Update a stylist profile"""
    try:
        existing = supabase.table("stylists").select("*").eq("user_id", user_id).execute()
        if not existing.data:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Stylist not found"
            )
        
        update_data = stylist_update.model_dump(exclude_unset=True)
        update_data.pop("provider_type", None)  # the provider type is fixed at sign up
        if not update_data:
            return existing.data[0]
        if update_data.get("business_name") and update_data["business_name"] != existing.data[0].get("business_name"):
            assert_business_name_free(update_data["business_name"], exclude_user_id=user_id)
        
        # Phase 1.9: Filter out fields that might not exist in DB yet
        # This provides graceful fallback if migration hasn't been run
        existing_fields = set(existing.data[0].keys())
        safe_update_data = {k: v for k, v in update_data.items() if k in existing_fields or k in ['hourly_rate', 'is_verified', 'is_premium', 'bio', 'location']}
        
        # Log if we're skipping any fields
        skipped_fields = set(update_data.keys()) - set(safe_update_data.keys())
        if skipped_fields:
            logging.warning(f"Skipping fields not in DB: {skipped_fields}")
        
        if not safe_update_data:
            return existing.data[0]
        
        response = supabase.table("stylists").update(safe_update_data).eq("user_id", user_id).execute()
        return response.data[0]
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to update stylist: {str(e)}"
        )

@api_router.delete("/stylists/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_stylist(user_id: int):
    """Delete a stylist profile"""
    try:
        existing = supabase.table("stylists").select("*").eq("user_id", user_id).execute()
        if not existing.data:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Stylist not found"
            )
        
        supabase.table("stylists").delete().eq("user_id", user_id).execute()
        return None
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to delete stylist: {str(e)}"
        )


# ==================== WALLETS ENDPOINTS ====================

@api_router.post("/wallets", response_model=WalletResponse, status_code=status.HTTP_201_CREATED)
def create_wallet(wallet_data: WalletCreate):
    """Create a new wallet"""
    try:
        # Verify user exists
        user = supabase.table("users").select("*").eq("auth_id", wallet_data.user_auth_id).execute()
        if not user.data:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="User not found with this auth_id"
            )
        
        # Check if wallet already exists
        existing = supabase.table("wallets").select("*").eq("user_auth_id", wallet_data.user_auth_id).execute()
        if existing.data:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Wallet already exists for this user"
            )
        
        wallet_dict = {
            "user_auth_id": wallet_data.user_auth_id,
            "balance": wallet_data.balance
        }
        
        response = supabase.table("wallets").insert(wallet_dict).execute()
        return response.data[0]
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to create wallet: {str(e)}"
        )

@api_router.get("/wallets", response_model=List[WalletResponse])
def get_all_wallets():
    """Get all wallets"""
    try:
        response = supabase.table("wallets").select("*").execute()
        return response.data
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to fetch wallets: {str(e)}"
        )

@api_router.get("/wallets/{wallet_id}", response_model=WalletResponse)
def get_wallet(wallet_id: int):
    """Get a specific wallet by ID"""
    try:
        response = supabase.table("wallets").select("*").eq("id", wallet_id).execute()
        if not response.data:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Wallet not found"
            )
        return response.data[0]
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to fetch wallet: {str(e)}"
        )

@api_router.get("/wallets/by-auth/{auth_id}", response_model=WalletResponse)
def get_wallet_by_auth_id(auth_id: str):
    """Get wallet by user auth_id"""
    try:
        response = supabase.table("wallets").select("*").eq("user_auth_id", auth_id).execute()
        if not response.data:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Wallet not found for this user"
            )
        return response.data[0]
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to fetch wallet: {str(e)}"
        )

@api_router.put("/wallets/{wallet_id}", response_model=WalletResponse)
def update_wallet(wallet_id: int, wallet_update: WalletUpdate):
    """Update a wallet (e.g., top-up balance)"""
    try:
        existing = supabase.table("wallets").select("*").eq("id", wallet_id).execute()
        if not existing.data:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Wallet not found"
            )
        
        update_data = wallet_update.model_dump(exclude_unset=True)
        if not update_data:
            return existing.data[0]
        
        response = supabase.table("wallets").update(update_data).eq("id", wallet_id).execute()
        return response.data[0]
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to update wallet: {str(e)}"
        )

@api_router.post("/wallets/{wallet_id}/topup")
def topup_wallet(wallet_id: int, amount: float):
    """Top-up wallet balance (simulation for Phase 1)"""
    try:
        if amount <= 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Top-up amount must be greater than 0"
            )
        
        existing = supabase.table("wallets").select("*").eq("id", wallet_id).execute()
        if not existing.data:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Wallet not found"
            )
        
        current_balance = existing.data[0]["balance"]
        new_balance = current_balance + amount
        
        response = supabase.table("wallets").update({"balance": new_balance}).eq("id", wallet_id).execute()
        return {
            "message": "Top-up successful",
            "previous_balance": current_balance,
            "amount_added": amount,
            "new_balance": new_balance
        }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to top-up wallet: {str(e)}"
        )

@api_router.delete("/wallets/{wallet_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_wallet(wallet_id: int):
    """Delete a wallet"""
    try:
        existing = supabase.table("wallets").select("*").eq("id", wallet_id).execute()
        if not existing.data:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Wallet not found"
            )
        
        supabase.table("wallets").delete().eq("id", wallet_id).execute()
        return None
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to delete wallet: {str(e)}"
        )


# ==================== PAYSTACK PAYMENT ENDPOINTS (Phase 2.2) ====================

def get_paystack_headers():
    """Get Paystack API headers with secret key"""
    secret_key = os.environ.get('PAYSTACK_SECRET_KEY')
    if not secret_key:
        return None
    return {
        "Authorization": f"Bearer {secret_key}",
        "Content-Type": "application/json",
    }


@api_router.post("/payments/paystack/initialize")
def initialize_paystack_payment(request: PaymentInitRequest):
    """Initialize a Paystack transaction for wallet top-up ONLY"""
    try:
        # ONLY allow wallet_topup - bookings must use wallet payment
        if request.purpose != "wallet_topup":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Paystack is only available for wallet top-ups. Use /api/bookings/{id}/pay-with-wallet for booking payments."
            )
        
        headers = get_paystack_headers()
        if not headers:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Payment gateway not configured. PAYSTACK_SECRET_KEY is missing."
            )
        
        # Validate amount
        if request.amount <= 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Amount must be greater than 0"
            )
        
        # Generate unique reference
        reference = f"istylist_{request.purpose}_{uuid.uuid4().hex[:12]}"
        
        # Convert amount to kobo (Paystack uses smallest currency unit)
        amount_kobo = int(request.amount * 100)
        
        # Prepare Paystack payload
        callback_url = os.environ.get('PAYSTACK_CALLBACK_URL', '')
        payload = {
            "email": request.email,
            "amount": amount_kobo,
            "reference": reference,
            "metadata": {
                "purpose": request.purpose,
                "custom_fields": [
                    {"display_name": "Purpose", "variable_name": "purpose", "value": request.purpose}
                ]
            }
        }
        if callback_url:
            payload["callback_url"] = callback_url
        
        # Call Paystack API
        response = requests.post(
            "https://api.paystack.co/transaction/initialize",
            json=payload,
            headers=headers,
            timeout=30
        )
        
        if response.status_code != 200:
            logging.error(f"Paystack initialize failed: {response.text}")
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail="Failed to initialize payment with Paystack"
            )
        
        paystack_data = response.json()
        
        if not paystack_data.get("status"):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=paystack_data.get("message", "Paystack initialization failed")
            )
        
        # Save payment record
        payment_record = {
            "reference": reference,
            "email": request.email,
            "amount": request.amount,
            "purpose": request.purpose,
            "payment_provider": "paystack",
            "status": "pending",
            "paystack_access_code": paystack_data["data"].get("access_code"),
            "created_at": datetime.utcnow().isoformat()
        }
        
        if check_table_exists("payments"):
            supabase.table("payments").insert(payment_record).execute()
        
        return {
            "status": True,
            "message": "Authorization URL created",
            "authorization_url": paystack_data["data"]["authorization_url"],
            "access_code": paystack_data["data"]["access_code"],
            "reference": reference
        }
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Payment initialization error: {str(e)}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to initialize payment: {str(e)}"
        )


@api_router.get("/payments/paystack/verify")
async def verify_paystack_payment(reference: str = Query(..., description="Payment reference")):
    """Verify a Paystack transaction and process wallet/escrow credit"""
    try:
        headers = get_paystack_headers()
        if not headers:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Payment gateway not configured"
            )
        
        # Check if already processed (idempotent)
        if check_table_exists("payments"):
            existing = supabase.table("payments").select("*").eq("reference", reference).execute()
            if existing.data:
                payment = existing.data[0]
                if payment.get("status") == "success" and payment.get("processed"):
                    return {
                        "status": "success",
                        "message": "Payment already verified and processed",
                        "reference": reference,
                        "amount": payment.get("amount")
                    }
        
        # Verify with Paystack
        response = requests.get(
            f"https://api.paystack.co/transaction/verify/{reference}",
            headers=headers,
            timeout=30
        )
        
        if response.status_code != 200:
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail="Failed to verify payment with Paystack"
            )
        
        paystack_data = response.json()
        
        if not paystack_data.get("status"):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Payment verification failed"
            )
        
        transaction = paystack_data["data"]
        tx_status = transaction.get("status")
        
        # Update payment status
        if check_table_exists("payments"):
            supabase.table("payments").update({
                "status": tx_status,
                "paystack_response": transaction,
                "verified_at": datetime.utcnow().isoformat()
            }).eq("reference", reference).execute()
        
        # If successful, process the payment
        if tx_status == "success":
            metadata = transaction.get("metadata", {})
            purpose = metadata.get("purpose", "wallet_topup")
            booking_id = metadata.get("booking_id")
            email = transaction.get("customer", {}).get("email")
            amount_naira = transaction.get("amount", 0) / 100  # Convert from kobo
            
            # Get user by email
            user_response = supabase.table("users").select("auth_id").eq("email", email).execute()
            if not user_response.data:
                logging.warning(f"User not found for email: {email}")
                return {
                    "status": "success",
                    "message": "Payment verified but user not found for wallet credit",
                    "reference": reference,
                    "amount": amount_naira
                }
            
            user_auth_id = user_response.data[0]["auth_id"]
            
            if purpose == "wallet_topup":
                # Credit wallet available_balance
                await _credit_wallet(user_auth_id, amount_naira, "TOPUP", reference)
            elif purpose == "booking_escrow" and booking_id:
                # Move to escrow_balance
                await _credit_escrow(user_auth_id, amount_naira, booking_id, reference)
                # Update booking status from pending_payment to pending
                if check_table_exists("bookings"):
                    supabase.table("bookings").update({
                        "status": "pending",
                        "payment_reference": reference,
                        "payment_status": "paid"
                    }).eq("id", booking_id).execute()
            
            # Mark as processed
            if check_table_exists("payments"):
                supabase.table("payments").update({
                    "processed": True,
                    "processed_at": datetime.utcnow().isoformat()
                }).eq("reference", reference).execute()
            
            # Create notification for wallet topup success
            if purpose == "wallet_topup":
                await create_notification(
                    recipient_auth_id=user_auth_id,
                    notification_type="wallet_topup_success",
                    title="Wallet Top-Up Successful",
                    message=f"Your wallet has been credited with {CURRENCY}{amount_naira:,.2f}",
                    metadata={
                        "amount": amount_naira,
                        "reference": reference
                    }
                )
        
        return {
            "status": tx_status,
            "message": f"Payment {tx_status}",
            "reference": reference,
            "amount": transaction.get("amount", 0) / 100
        }
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Payment verification error: {str(e)}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to verify payment: {str(e)}"
        )


async def _credit_wallet(user_auth_id: str, amount: float, tx_type: str, reference: str):
    """Credit user's available wallet balance with proper transaction logging"""
    try:
        # Idempotency check - don't credit twice for same reference
        if check_table_exists("payments"):
            existing = supabase.table("payments").select("id, processed").eq("reference", reference).execute()
            if existing.data and existing.data[0].get("processed"):
                logging.info(f"Reference {reference} already processed, skipping wallet credit")
                return
        
        # Also check wallet_transactions for this reference
        if check_table_exists("wallet_transactions"):
            existing_tx = supabase.table("wallet_transactions").select("id").eq("reference", reference).execute()
            if existing_tx.data:
                logging.info(f"Transaction already exists for reference {reference}, skipping")
                return
        
        # Get or create wallet
        wallet_response = supabase.table("wallets").select("*").eq("user_auth_id", user_auth_id).execute()
        
        if wallet_response.data:
            wallet = wallet_response.data[0]
            new_balance = (wallet.get("balance") or 0) + amount
            supabase.table("wallets").update({"balance": new_balance}).eq("id", wallet["id"]).execute()
        else:
            # Create wallet with balance
            supabase.table("wallets").insert({
                "user_auth_id": user_auth_id,
                "balance": amount
            }).execute()
        
        # Record transaction with proper field values matching DB constraints
        # type: 'credit' or 'debit', direction: 'credit' or 'debit', status: 'pending'|'completed'|'failed'
        if check_table_exists("wallet_transactions"):
            supabase.table("wallet_transactions").insert({
                "user_auth_id": user_auth_id,
                "auth_id": user_auth_id,  # Ensure auth_id is always set
                "type": "credit",  # DB constraint: 'credit' or 'debit'
                "direction": "credit",  # lowercase
                "amount": amount,
                "reference": reference,
                "description": f"Wallet top-up: {CURRENCY}{amount:,.2f}",
                "status": "completed",
                "created_at": datetime.utcnow().isoformat()
            }).execute()
        
        logging.info(f"Wallet credited: {amount} for user {user_auth_id}, ref {reference}")
    except Exception as e:
        logging.error(f"Failed to credit wallet: {str(e)}")


async def _credit_escrow(user_auth_id: str, amount: float, booking_id: int, reference: str):
    """Hold funds in escrow for a booking with proper transaction logging"""
    try:
        # Idempotency check - don't credit escrow twice for same booking+reference
        if check_table_exists("wallet_transactions"):
            existing_tx = supabase.table("wallet_transactions").select("id").eq(
                "reference", reference
            ).execute()
            if existing_tx.data:
                logging.info(f"Escrow transaction already exists for reference {reference}, skipping")
                return
        
        # Get or create wallet
        wallet_response = supabase.table("wallets").select("*").eq("user_auth_id", user_auth_id).execute()
        
        if wallet_response.data:
            wallet = wallet_response.data[0]
            new_escrow = (wallet.get("escrow_balance") or 0) + amount
            supabase.table("wallets").update({"escrow_balance": new_escrow}).eq("id", wallet["id"]).execute()
        else:
            supabase.table("wallets").insert({
                "user_auth_id": user_auth_id,
                "balance": 0,
                "escrow_balance": amount
            }).execute()
        
        # Record transaction with proper field values matching DB constraints
        if check_table_exists("wallet_transactions"):
            supabase.table("wallet_transactions").insert({
                "user_auth_id": user_auth_id,
                "auth_id": user_auth_id,  # Ensure auth_id is always set
                "type": "credit",  # DB constraint: 'credit' or 'debit'
                "direction": "credit",  # lowercase - escrow hold is a credit to escrow
                "amount": amount,
                "reference": reference,
                "booking_id": booking_id,
                "description": f"Escrow hold for booking #{booking_id}",
                "status": "completed",
                "created_at": datetime.utcnow().isoformat()
            }).execute()
        
        logging.info(f"Escrow credited: {amount} for user {user_auth_id}, booking {booking_id}")
    except Exception as e:
        logging.error(f"Failed to credit escrow: {str(e)}")



_earnings_repair_at: dict = {}


def _repair_missing_earnings_rows(auth_id: str, force: bool = False) -> int:
    """Self-heal the history: a completed booking whose escrow was released to this provider (a successful
    `escrow_release_<id>` payment exists) must have an earnings row in wallet_transactions. Older releases could
    credit the balance but fail to record the row, which left Earnings at 0 and the history without them.
    Idempotent and never touches balances. Runs at most once per 10 minutes per provider."""
    try:
        if not auth_id or not check_table_exists("wallet_transactions") or not check_table_exists("payments"):
            return 0
        now_ts = _clock.time()
        if not force and now_ts - _earnings_repair_at.get(auth_id, 0) < 600:
            return 0
        _earnings_repair_at[auth_id] = now_ts
        if len(_earnings_repair_at) > 5000:
            _earnings_repair_at.clear()
        bookings = supabase.table("bookings").select("id,platform_fee_amount").eq("provider_id", auth_id).eq("status", "completed").limit(1000).execute().data or []
        if not bookings:
            return 0
        fee_by_id = {b["id"]: float(b.get("platform_fee_amount") or 0) for b in bookings}
        refs = [f"escrow_release_{i}" for i in fee_by_id]
        pays = supabase.table("payments").select("reference,amount,processed_at,created_at").in_("reference", refs).eq("status", "success").execute().data or []
        if not pays:
            return 0
        have = set()
        for col in ("auth_id", "user_auth_id"):
            try:
                rows = supabase.table("wallet_transactions").select("booking_id").eq(col, auth_id).eq("direction", "credit").in_("booking_id", list(fee_by_id)).execute().data or []
                have |= {r.get("booking_id") for r in rows}
            except Exception:
                pass
        added = 0
        for p in pays:
            try:
                bid = int(str(p["reference"]).replace("escrow_release_", ""))
            except ValueError:
                continue
            if bid in have or bid not in fee_by_id:
                continue
            net = round(float(p.get("amount") or 0) - fee_by_id[bid], 2)
            if net <= 0:
                continue
            try:
                supabase.table("wallet_transactions").insert({
                    "user_auth_id": auth_id,
                    "auth_id": auth_id,
                    "type": "credit",
                    "direction": "credit",
                    "amount": net,
                    "reference": f"escrow_release_{bid}_p",
                    "booking_id": bid,
                    "description": f"Earnings from booking #{bid}",
                    "status": "completed",
                    "created_at": p.get("processed_at") or p.get("created_at") or datetime.utcnow().isoformat(),
                }).execute()
                added += 1
            except Exception as ins_err:
                logging.warning(f"earnings repair: could not add row for booking {bid}: {ins_err}")
        if added:
            logging.info(f"earnings repair: added {added} missing earnings rows for {auth_id}")
        return added
    except Exception as e:  # noqa: BLE001
        logging.warning(f"earnings repair skipped: {e}")
        return 0


def _payer_of(booking_id: int, default: Optional[str]) -> Optional[str]:
    """Whose wallet funded this booking: the group member who paid their own share, else the booking owner."""
    try:
        r = supabase.table("bookings").select("payer_auth_id").eq("id", booking_id).execute().data
        if r and r[0].get("payer_auth_id"):
            return r[0]["payer_auth_id"]
    except Exception:  # noqa: BLE001  (column not migrated yet)
        pass
    return default


async def _release_escrow_to_provider(booking_id: int, provider_auth_id: str, customer_auth_id: str):
    """Release escrow funds to provider when booking is completed"""
    customer_auth_id = _payer_of(booking_id, customer_auth_id)
    try:
        # Check for idempotency using payments table - don't release twice
        release_ref = f"escrow_release_{booking_id}"
        if check_table_exists("payments"):
            existing_release = supabase.table("payments").select("id").eq(
                "reference", release_ref
            ).eq("status", "success").execute()
            if existing_release.data:
                logging.info(f"Escrow already released for booking {booking_id}")
                return
        
        # Also check wallet_transactions as backup
        if check_table_exists("wallet_transactions"):
            existing_tx = supabase.table("wallet_transactions").select("id").eq(
                "booking_id", booking_id
            ).eq("description", f"Escrow released for booking #{booking_id}").execute()
            if existing_tx.data:
                logging.info(f"Escrow release transaction exists for booking {booking_id}")
                return
        
        # Get the booking to find the amount
        booking_response = supabase.table("bookings").select("*").eq("id", booking_id).execute()
        if not booking_response.data:
            logging.warning(f"Booking {booking_id} not found for escrow release")
            return
        
        booking = booking_response.data[0]
        
        # Calculate total amount from booking_services if available
        amount = 0
        if check_table_exists("booking_services"):
            services_response = supabase.table("booking_services").select("price").eq("booking_id", booking_id).execute()
            if services_response.data:
                amount = sum(float(svc.get("price", 0) or 0) for svc in services_response.data) + float(booking.get("travel_fee") or 0)
        
        # Fallback to booking.total_amount
        if amount == 0:
            amount = float(booking.get("total_amount", 0) or 0)
        
        # Fallback to booking.service_price (legacy)
        if amount == 0:
            amount = float(booking.get("service_price", 0) or 0)
        
        # Fallback to payment record
        if amount == 0 and check_table_exists("payments"):
            payment_response = supabase.table("payments").select("amount").eq("booking_id", booking_id).eq("status", "success").execute()
            if payment_response.data:
                amount = float(payment_response.data[0].get("amount", 0))
        
        if amount <= 0:
            logging.warning(f"No amount found for booking {booking_id}")
            return
        
        # Deduct from customer's escrow balance
        customer_wallet = supabase.table("wallets").select("*").eq("user_auth_id", customer_auth_id).execute()
        if customer_wallet.data:
            wallet = customer_wallet.data[0]
            new_escrow = max(0, (wallet.get("escrow_balance") or 0) - amount)
            supabase.table("wallets").update({"escrow_balance": new_escrow}).eq("id", wallet["id"]).execute()
        
        # Platform commission (rate set in Admin > Financial Settings; 0 = none). The customer paid `amount`;
        # the provider receives amount minus the commission, which stays with the platform.
        fee_settings = _load_withdrawal_fee_settings()
        commission_pct = float(fee_settings.get("booking_commission_percentage") or 0)
        from vat_fees import compute_fee
        split = compute_fee(amount, commission_pct, fee_settings)  # VAT, when switched on, applies to iStylist's fee only
        platform_fee = split["fee"]
        vat_amount = split["vat"]
        provider_amount = split["provider_net"]
        if platform_fee > 0:
            try:
                supabase.table("bookings").update({
                    "platform_fee_amount": platform_fee,
                    "platform_fee_percentage": commission_pct,
                }).eq("id", booking_id).execute()
            except Exception as fee_err:
                logging.warning(f"could not record platform fee on booking {booking_id}: {fee_err}")
            try:  # separate update so a missing VAT column (phase99 not run yet) never loses the fee record above
                supabase.table("bookings").update({"vat_amount": vat_amount, "vat_percentage": split["vat_percent"], "vat_mode": split["vat_mode"] if vat_amount else None, "gross_amount": amount}).eq("id", booking_id).execute()
            except Exception as vat_err:
                logging.warning(f"could not record VAT on booking {booking_id}: {vat_err}")

        # Credit to provider's available balance
        provider_wallet = supabase.table("wallets").select("*").eq("user_auth_id", provider_auth_id).execute()
        if provider_wallet.data:
            wallet = provider_wallet.data[0]
            new_balance = (wallet.get("balance") or 0) + provider_amount
            supabase.table("wallets").update({"balance": new_balance}).eq("id", wallet["id"]).execute()
        else:
            supabase.table("wallets").insert({
                "user_auth_id": provider_auth_id,
                "balance": provider_amount,
                "escrow_balance": 0
            }).execute()
        
        # Record payment for idempotency tracking
        if check_table_exists("payments"):
            supabase.table("payments").insert({
                "reference": release_ref,
                "amount": amount,
                "purpose": "escrow_release",
                "payment_provider": "internal",
                "booking_id": booking_id,
                "status": "success",
                "processed": True,
                "created_at": datetime.utcnow().isoformat(),
                "processed_at": datetime.utcnow().isoformat()
            }).execute()
        
        # Record transactions with proper field values
        if check_table_exists("wallet_transactions"):
            # Each side gets its own row AND its own reference (a shared reference can collide with a unique rule
            # in the database and silently drop the provider's earnings row). A failure on one side never blocks the other.
            try:
                supabase.table("wallet_transactions").insert({
                    "user_auth_id": customer_auth_id,
                    "auth_id": customer_auth_id,
                    "type": "debit",  # DB constraint: 'credit' or 'debit'
                    "direction": "debit",  # lowercase
                    "amount": amount,
                    "reference": f"{release_ref}_c",
                    "booking_id": booking_id,
                    "description": f"Escrow released for booking #{booking_id}",
                    "status": "completed",
                    "created_at": datetime.utcnow().isoformat()
                }).execute()
            except Exception as tx_err:
                logging.error(f"escrow release: customer transaction row failed for booking {booking_id}: {tx_err}")
            try:
                supabase.table("wallet_transactions").insert({
                    "user_auth_id": provider_auth_id,
                    "auth_id": provider_auth_id,
                    "type": "credit",  # DB constraint: 'credit' or 'debit'
                    "direction": "credit",  # lowercase
                    "amount": provider_amount,
                    "reference": f"{release_ref}_p",
                    "booking_id": booking_id,
                    "description": f"Earnings from booking #{booking_id}" + (f" (after {commission_pct:g}% platform fee" + (f" + ₦{vat_amount:,.2f} VAT on the fee" if vat_amount and split["vat_mode"] == "added" else (" incl. VAT" if vat_amount else "")) + ")" if platform_fee > 0 else ""),
                    "status": "completed",
                    "created_at": datetime.utcnow().isoformat()
                }).execute()
            except Exception as tx_err:
                logging.error(f"escrow release: provider earnings row failed for booking {booking_id}: {tx_err}")
        
        logging.info(f"Escrow released: {amount} from customer {customer_auth_id} to provider {provider_auth_id} for booking #{booking_id}")
    except Exception as e:
        logging.error(f"Failed to release escrow: {str(e)}")


async def _refund_escrow_to_customer(booking_id: int, customer_auth_id: str):
    """Refund escrow funds to customer when booking is canceled or declined"""
    customer_auth_id = _payer_of(booking_id, customer_auth_id)
    try:
        # Check for idempotency using payments table - don't refund twice
        refund_ref = f"escrow_refund_{booking_id}"
        if check_table_exists("payments"):
            existing_refund = supabase.table("payments").select("id").eq(
                "reference", refund_ref
            ).eq("status", "success").execute()
            if existing_refund.data:
                logging.info(f"Escrow already refunded for booking {booking_id}")
                return
        
        # Also check wallet_transactions as backup
        if check_table_exists("wallet_transactions"):
            existing_tx = supabase.table("wallet_transactions").select("id").eq(
                "booking_id", booking_id
            ).eq("description", f"Refund for booking #{booking_id}").execute()
            if existing_tx.data:
                logging.info(f"Refund transaction exists for booking {booking_id}")
                return
        
        # Get the booking to find the amount
        booking_response = supabase.table("bookings").select("*").eq("id", booking_id).execute()
        if not booking_response.data:
            logging.warning(f"Booking {booking_id} not found for escrow refund")
            return
        
        booking = booking_response.data[0]
        
        # Calculate total amount from booking_services if available
        amount = 0
        if check_table_exists("booking_services"):
            services_response = supabase.table("booking_services").select("price").eq("booking_id", booking_id).execute()
            if services_response.data:
                amount = sum(float(svc.get("price", 0) or 0) for svc in services_response.data) + float(booking.get("travel_fee") or 0)
        
        # Fallback to booking.total_amount
        if amount == 0:
            amount = float(booking.get("total_amount", 0) or 0)
        
        # Fallback to booking.service_price (legacy)
        if amount == 0:
            amount = float(booking.get("service_price", 0) or 0)
        
        # Fallback to payment record
        if amount == 0 and check_table_exists("payments"):
            payment_response = supabase.table("payments").select("amount").eq("booking_id", booking_id).eq("status", "success").execute()
            if payment_response.data:
                amount = float(payment_response.data[0].get("amount", 0))
        
        if amount <= 0:
            logging.warning(f"No amount found for booking {booking_id} refund")
            return
        
        # Move from escrow to available balance for customer
        customer_wallet = supabase.table("wallets").select("*").eq("user_auth_id", customer_auth_id).execute()
        if customer_wallet.data:
            wallet = customer_wallet.data[0]
            new_escrow = max(0, (wallet.get("escrow_balance") or 0) - amount)
            new_balance = (wallet.get("balance") or 0) + amount
            supabase.table("wallets").update({
                "escrow_balance": new_escrow,
                "balance": new_balance
            }).eq("id", wallet["id"]).execute()
        else:
            logging.warning(f"Customer wallet not found for {customer_auth_id}")
            return
        
        # Record payment for idempotency tracking
        if check_table_exists("payments"):
            supabase.table("payments").insert({
                "reference": refund_ref,
                "amount": amount,
                "purpose": "escrow_refund",
                "payment_provider": "internal",
                "booking_id": booking_id,
                "status": "success",
                "processed": True,
                "created_at": datetime.utcnow().isoformat(),
                "processed_at": datetime.utcnow().isoformat()
            }).execute()
        
        # Record transaction with proper field values
        if check_table_exists("wallet_transactions"):
            supabase.table("wallet_transactions").insert({
                "user_auth_id": customer_auth_id,
                "auth_id": customer_auth_id,
                "type": "credit",  # DB constraint: 'credit' or 'debit'
                "direction": "credit",  # lowercase - refund is credit to available
                "amount": amount,
                "reference": refund_ref,
                "booking_id": booking_id,
                "description": f"Refund for booking #{booking_id}",
                "status": "completed",
                "created_at": datetime.utcnow().isoformat()
            }).execute()
        
        logging.info(f"Escrow refunded: {amount} to customer {customer_auth_id} for booking #{booking_id}")
    except Exception as e:
        logging.error(f"Failed to refund escrow: {str(e)}")


def _booking_amount(booking: dict) -> float:
    """Total the customer paid for a booking (same sources as the escrow helpers)."""
    booking_id = booking["id"]
    amount = 0.0
    if check_table_exists("booking_services"):
        rows = supabase.table("booking_services").select("price").eq("booking_id", booking_id).execute().data or []
        if rows:
            amount = sum(float(r.get("price", 0) or 0) for r in rows) + float(booking.get("travel_fee") or 0)
    if amount == 0:
        amount = float(booking.get("total_amount", 0) or 0)
    if amount == 0:
        amount = float(booking.get("service_price", 0) or 0)
    if amount == 0 and check_table_exists("payments"):
        rows = supabase.table("payments").select("amount").eq("booking_id", booking_id).eq("status", "success").execute().data or []
        if rows:
            amount = float(rows[0].get("amount", 0) or 0)
    return amount


def _booking_is_paid(booking: dict) -> bool:
    if booking.get("payment_status") == "paid":
        return True
    try:
        if check_table_exists("payments"):
            r = supabase.table("payments").select("id").eq("booking_id", booking["id"]).eq("status", "success").execute()
            if r.data:
                return True
    except Exception:
        pass
    return False


async def _refund_if_paid(booking: dict):
    """Refund escrow to the customer only when a payment exists (used by the auto-cancel job)."""
    if booking.get("customer_auth_id") and _booking_is_paid(booking):
        await _refund_escrow_to_customer(booking["id"], booking["customer_auth_id"])


async def _settle_late_cancel(booking: dict, penalty_pct: float) -> dict:
    """
    Customer cancelled inside the cutoff window: penalty (penalty_pct % of the booking) goes to the provider
    (minus the normal booking commission), the rest is refunded to the customer. Idempotent.
    """
    booking_id = booking["id"]
    cust, prov = _payer_of(booking_id, booking.get("customer_auth_id")), booking.get("provider_id")
    amount = _booking_amount(booking)
    if not (cust and prov) or amount <= 0 or not _booking_is_paid(booking):
        return {"penalty": 0.0, "refund": 0.0}
    ref = f"late_cancel_{booking_id}"
    if check_table_exists("payments"):
        done = supabase.table("payments").select("id").eq("reference", ref).eq("status", "success").execute()
        if done.data:
            return {"penalty": 0.0, "refund": 0.0}
    penalty = round(amount * penalty_pct / 100.0, 2)
    refund = round(amount - penalty, 2)
    commission_pct = float(_load_withdrawal_fee_settings().get("booking_commission_percentage") or 0)
    platform_fee = round(penalty * commission_pct / 100.0, 2) if commission_pct > 0 else 0.0
    provider_amount = round(penalty - platform_fee, 2)

    cw = supabase.table("wallets").select("*").eq("user_auth_id", cust).execute().data
    if not cw:
        return {"penalty": 0.0, "refund": 0.0}
    w = cw[0]
    supabase.table("wallets").update({
        "escrow_balance": max(0, (w.get("escrow_balance") or 0) - amount),
        "balance": (w.get("balance") or 0) + refund,
    }).eq("id", w["id"]).execute()

    pw = supabase.table("wallets").select("*").eq("user_auth_id", prov).execute().data
    if pw:
        supabase.table("wallets").update({"balance": (pw[0].get("balance") or 0) + provider_amount}).eq("id", pw[0]["id"]).execute()
    else:
        supabase.table("wallets").insert({"user_auth_id": prov, "balance": provider_amount, "escrow_balance": 0}).execute()

    now_iso = datetime.utcnow().isoformat()
    if check_table_exists("payments"):
        supabase.table("payments").insert({
            "reference": ref, "amount": amount, "purpose": "late_cancel_settlement",
            "payment_provider": "internal", "booking_id": booking_id, "status": "success",
            "processed": True, "created_at": now_iso, "processed_at": now_iso,
        }).execute()
    if check_table_exists("wallet_transactions"):
        rows = []
        if refund > 0:
            rows.append((cust, "credit", refund, f"Refund for booking #{booking_id} (after {penalty_pct:g}% late-cancellation fee)"))
        if penalty > 0:
            rows.append((cust, "debit", penalty, f"Late-cancellation fee for booking #{booking_id}"))
        if provider_amount > 0:
            rows.append((prov, "credit", provider_amount, f"Late-cancellation fee from booking #{booking_id}"
                         + (f" (after {commission_pct:g}% platform fee)" if platform_fee > 0 else "")))
        for uid, kind, amt, desc in rows:
            supabase.table("wallet_transactions").insert({
                "user_auth_id": uid, "auth_id": uid, "type": kind, "direction": kind, "amount": amt,
                "reference": ref, "booking_id": booking_id, "description": desc,
                "status": "completed", "created_at": now_iso,
            }).execute()
    try:
        supabase.table("bookings").update({"late_cancel_penalty": penalty, "canceled_by": "customer"}).eq("id", booking_id).execute()
    except Exception:
        pass
    return {"penalty": penalty, "refund": refund}


@api_router.post("/webhooks/paystack")
async def paystack_webhook(request: Request, x_paystack_signature: str = Header(None)):
    """Handle Paystack webhook events"""
    try:
        # Verify signature
        secret_key = os.environ.get('PAYSTACK_SECRET_KEY')
        if not secret_key:
            raise HTTPException(status_code=503, detail="Payment gateway not configured")
        
        body = await request.body()
        
        # The signature is mandatory: unsigned or wrongly signed calls are rejected.
        expected_signature = hmac.new(
            secret_key.encode(),
            body,
            hashlib.sha512
        ).hexdigest()
        if not x_paystack_signature or not hmac.compare_digest(x_paystack_signature, expected_signature):
            logging.warning("Invalid or missing Paystack webhook signature")
            raise HTTPException(status_code=400, detail="Invalid signature")
        
        # Parse event
        try:
            event_data = await request.json()
        except:
            raise HTTPException(status_code=400, detail="Invalid JSON")
        
        event = event_data.get("event")
        data = event_data.get("data", {})
        
        logging.info(f"Paystack webhook: {event}")
        
        # Handle charge.success
        if event == "charge.success":
            reference = data.get("reference")
            if reference and (str(reference).startswith("istylist_evt_") or str(reference).startswith("istylist_evpromo_")):
                # Event tickets: confirm the payment and issue the QR/PIN tickets.
                from events_routes import fulfil_event_reference
                fulfil_event_reference(reference)
            elif reference and str(reference).startswith("istylist_shop_order_"):
                # Guests may close the tab before returning to the site: confirm the order here too.
                await verify_paystack_shop_payment(reference)
            elif reference:
                # Reuse verification logic
                await verify_paystack_payment(reference)
        
        # Log webhook for audit
        if check_table_exists("webhook_logs"):
            supabase.table("webhook_logs").insert({
                "provider": "paystack",
                "event": event,
                "data": data,
                "created_at": datetime.utcnow().isoformat()
            }).execute()
        
        return {"status": "ok"}
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Webhook error: {str(e)}")
        return {"status": "ok"}  # Always return 200 to Paystack



# ===========================================================================
# FLUTTERWAVE PAYMENT ENDPOINTS (Phase 4.x - replaces Paystack as default)
# ---------------------------------------------------------------------------
# Purpose: wallet top-up via Flutterwave v3 hosted checkout.
# Booking payments STILL go through the wallet (`/bookings/{id}/pay-with-wallet`).
# Paystack endpoints above remain dormant so we can roll back instantly by
# repointing the frontend `paymentsAPI` if needed.
# ===========================================================================

FLUTTERWAVE_BASE = "https://api.flutterwave.com/v3"


class FlutterwaveInitRequest(BaseModel):
    amount: float  # major units (Naira), NOT kobo
    email: EmailStr
    purpose: str  # "wallet_topup" (only mode supported for now)
    booking_id: Optional[int] = None
    name: Optional[str] = None
    phone: Optional[str] = None
    redirect_url: Optional[str] = None  # client-supplied; backend appends nothing


def get_flw_headers():
    """Build Flutterwave Authorization headers. Returns None if no secret configured."""
    secret_key = os.environ.get("FLW_SECRET_KEY")
    if not secret_key:
        return None
    return {
        "Authorization": f"Bearer {secret_key}",
        "Content-Type": "application/json",
    }


def _generate_flw_tx_ref(purpose: str) -> str:
    """Unique tx_ref. Prefix matches existing Paystack scheme so dashboard/admin
    tooling can still filter by `istylist_*`."""
    return f"istylist_{purpose}_flw_{uuid.uuid4().hex[:12]}"


@api_router.post("/payments/flutterwave/initialize")
def initialize_flutterwave_payment(request: FlutterwaveInitRequest):
    """Initialize a Flutterwave hosted-checkout transaction for wallet top-up.

    Returns the same shape the frontend currently expects from the legacy
    Paystack initializer (`status`, `authorization_url`, `reference`), so the
    `paymentsAPI.initialize()` call site doesn't need restructuring.
    """
    try:
        # Only wallet_topup is supported - bookings go through wallet payment
        if request.purpose != "wallet_topup":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Flutterwave checkout is only available for wallet top-ups. "
                       "Use /api/bookings/{id}/pay-with-wallet for booking payments."
            )

        headers = get_flw_headers()
        if not headers:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Payment gateway not configured. FLW_SECRET_KEY is missing."
            )

        if request.amount <= 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Amount must be greater than 0"
            )

        tx_ref = _generate_flw_tx_ref(request.purpose)

        # Resolve redirect_url - if frontend didn't supply, leave it empty
        # (Flutterwave will then show a generic completion page).
        redirect_url = (request.redirect_url or "").strip()

        payload = {
            "tx_ref": tx_ref,
            "amount": f"{float(request.amount):.2f}",   # Flutterwave: major units, string OK
            "currency": "NGN",
            "payment_options": "card,banktransfer,ussd,account,mobilemoneyghana,mpesa",
            "customer": {
                "email": request.email,
                "name": request.name or request.email.split("@")[0],
                "phonenumber": request.phone or "",
            },
            "meta": {
                "purpose": request.purpose,
                "booking_id": request.booking_id,
                "user_email": request.email,
            },
            "customizations": {
                "title": "iStylist Wallet Top-Up",
                "description": f"Top up your iStylist wallet ({CURRENCY}{request.amount:,.2f})",
            },
        }
        if redirect_url:
            payload["redirect_url"] = redirect_url

        try:
            flw_resp = requests.post(
                f"{FLUTTERWAVE_BASE}/payments",
                json=payload,
                headers=headers,
                timeout=30,
            )
        except Exception as net_ex:
            logging.error(f"Flutterwave network error: {net_ex}")
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail="Could not reach payment gateway. Please try again."
            )

        if flw_resp.status_code not in (200, 201):
            logging.error(f"Flutterwave init non-2xx: {flw_resp.status_code} {flw_resp.text[:500]}")
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail="Failed to initialize payment with Flutterwave"
            )

        flw_data = flw_resp.json()
        if (flw_data.get("status") or "").lower() != "success" or not (flw_data.get("data") or {}).get("link"):
            logging.error(f"Flutterwave init unexpected payload: {flw_data}")
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=flw_data.get("message") or "Flutterwave initialization failed"
            )

        link = flw_data["data"]["link"]

        # Save pending payment record (reuses existing payments table)
        payment_record = {
            "reference": tx_ref,
            "email": request.email,
            "amount": request.amount,
            "purpose": request.purpose,
            "payment_provider": "flutterwave",
            "status": "pending",
            "created_at": datetime.utcnow().isoformat(),
        }
        try:
            if check_table_exists("payments"):
                supabase.table("payments").insert(payment_record).execute()
        except Exception as db_ex:
            logging.warning(f"Could not insert payment row (continuing): {db_ex}")

        # Backward-compatible response shape
        return {
            "status": True,
            "message": "Authorization URL created",
            "authorization_url": link,
            "reference": tx_ref,
            "provider": "flutterwave",
        }
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"initialize_flutterwave_payment error: {e}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to initialize payment: {e}"
        )


async def _flutterwave_verify_and_settle(tx_ref: Optional[str], transaction_id: Optional[str] = None):
    """Verify a Flutterwave transaction (by tx_ref preferred, else id) and apply
    the wallet/escrow credit. Idempotent. Returns a dict matching the legacy
    Paystack verify endpoint response so the frontend stays unchanged."""
    headers = get_flw_headers()
    if not headers:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Payment gateway not configured"
        )

    if not tx_ref and not transaction_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Either tx_ref or transaction_id is required"
        )

    # Idempotency check on our own payments table
    if tx_ref and check_table_exists("payments"):
        try:
            existing = supabase.table("payments").select("*").eq("reference", tx_ref).execute()
            if existing.data:
                payment = existing.data[0]
                if payment.get("status") == "success" and payment.get("processed"):
                    return {
                        "status": "success",
                        "message": "Payment already verified and processed",
                        "reference": tx_ref,
                        "amount": payment.get("amount"),
                        "provider": "flutterwave",
                    }
        except Exception as ex:
            logging.warning(f"flw verify idempotency lookup failed: {ex}")

    # Call Flutterwave verify
    try:
        if tx_ref:
            verify_resp = requests.get(
                f"{FLUTTERWAVE_BASE}/transactions/verify_by_reference",
                headers=headers,
                params={"tx_ref": tx_ref},
                timeout=30,
            )
        else:
            verify_resp = requests.get(
                f"{FLUTTERWAVE_BASE}/transactions/{transaction_id}/verify",
                headers=headers,
                timeout=30,
            )
    except Exception as net_ex:
        logging.error(f"flw verify network error: {net_ex}")
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Could not reach payment gateway"
        )

    if verify_resp.status_code != 200:
        logging.error(f"flw verify non-2xx: {verify_resp.status_code} {verify_resp.text[:500]}")
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Failed to verify payment with Flutterwave"
        )

    flw_data = verify_resp.json()
    if (flw_data.get("status") or "").lower() != "success":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=flw_data.get("message") or "Payment verification failed"
        )

    transaction = flw_data.get("data") or {}
    raw_status = (transaction.get("status") or "").lower()
    # Normalize to legacy contract: Paystack used "success", Flutterwave uses "successful"
    normalized_status = "success" if raw_status == "successful" else raw_status

    actual_tx_ref = transaction.get("tx_ref") or tx_ref
    amount_naira = float(transaction.get("amount") or 0)         # already major units
    charged_currency = (transaction.get("currency") or "NGN").upper()
    meta = transaction.get("meta") or {}
    purpose = meta.get("purpose") or "wallet_topup"
    booking_id = meta.get("booking_id")
    customer = transaction.get("customer") or {}
    email = customer.get("email") or meta.get("user_email")

    # Update payments row with raw payload + verified_at
    try:
        if check_table_exists("payments") and actual_tx_ref:
            supabase.table("payments").update({
                "status": normalized_status,
                "paystack_response": transaction,  # reuse existing JSON column for raw payload
                "verified_at": datetime.utcnow().isoformat(),
            }).eq("reference", actual_tx_ref).execute()
    except Exception as ex:
        logging.warning(f"flw verify: could not update payments row: {ex}")

    if normalized_status != "success":
        return {
            "status": normalized_status,
            "message": f"Payment {normalized_status}",
            "reference": actual_tx_ref,
            "amount": amount_naira,
            "provider": "flutterwave",
        }

    # Currency/amount sanity check
    if charged_currency != "NGN":
        logging.warning(f"flw verify: unexpected currency {charged_currency} on {actual_tx_ref}")

    expected_amount = None
    if check_table_exists("payments") and actual_tx_ref:
        try:
            row = supabase.table("payments").select("amount").eq("reference", actual_tx_ref).execute()
            if row.data:
                expected_amount = float(row.data[0].get("amount") or 0)
        except Exception:
            pass
    if expected_amount is not None and abs(amount_naira - expected_amount) > 0.01:
        logging.error(
            f"flw verify amount mismatch for {actual_tx_ref}: charged={amount_naira} expected={expected_amount}"
        )
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Payment amount mismatch"
        )

    # Find user & credit wallet/escrow
    user_auth_id = None
    if email:
        try:
            ures = supabase.table("users").select("auth_id").eq("email", email).execute()
            if ures.data:
                user_auth_id = ures.data[0]["auth_id"]
        except Exception as ex:
            logging.warning(f"flw verify: user lookup failed for {email}: {ex}")

    if not user_auth_id:
        logging.warning(f"flw verify: no user for email {email} (tx_ref={actual_tx_ref})")
        return {
            "status": "success",
            "message": "Payment verified but user not found for wallet credit",
            "reference": actual_tx_ref,
            "amount": amount_naira,
            "provider": "flutterwave",
        }

    try:
        if purpose == "wallet_topup":
            await _credit_wallet(user_auth_id, amount_naira, "TOPUP", actual_tx_ref)
        elif purpose == "booking_escrow" and booking_id:
            await _credit_escrow(user_auth_id, amount_naira, int(booking_id), actual_tx_ref)
            if check_table_exists("bookings"):
                supabase.table("bookings").update({
                    "status": "pending",
                    "payment_reference": actual_tx_ref,
                    "payment_status": "paid",
                }).eq("id", int(booking_id)).execute()
    except Exception as credit_ex:
        logging.error(f"flw verify: wallet/escrow credit failed for {actual_tx_ref}: {credit_ex}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Payment succeeded but wallet credit failed. Please contact support."
        )

    # Mark as processed (final idempotency gate)
    try:
        if check_table_exists("payments") and actual_tx_ref:
            supabase.table("payments").update({
                "processed": True,
                "processed_at": datetime.utcnow().isoformat(),
            }).eq("reference", actual_tx_ref).execute()
    except Exception:
        pass

    # Notify user
    if purpose == "wallet_topup":
        try:
            await create_notification(
                recipient_auth_id=user_auth_id,
                notification_type="wallet_topup_success",
                title="Wallet Top-Up Successful",
                message=f"Your wallet has been credited with {CURRENCY}{amount_naira:,.2f}",
                metadata={"amount": amount_naira, "reference": actual_tx_ref, "provider": "flutterwave"},
            )
        except Exception as ex:
            logging.warning(f"flw verify: notification failed: {ex}")

    return {
        "status": "success",
        "message": "Payment successful",
        "reference": actual_tx_ref,
        "amount": amount_naira,
        "provider": "flutterwave",
    }


@api_router.get("/payments/flutterwave/verify")
async def verify_flutterwave_payment(
    reference: Optional[str] = Query(None, description="Our tx_ref (preferred)"),
    tx_ref: Optional[str] = Query(None, description="Alias of `reference`"),
    transaction_id: Optional[str] = Query(None, description="Flutterwave numeric transaction_id (from redirect)"),
):
    """Verify a Flutterwave transaction by `tx_ref` (preferred) or
    `transaction_id` (also returned in the redirect). Idempotent."""
    try:
        ref = reference or tx_ref
        return await _flutterwave_verify_and_settle(ref, transaction_id)
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"verify_flutterwave_payment error: {e}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to verify payment: {e}"
        )


@api_router.post("/webhooks/flutterwave")
async def flutterwave_webhook(
    request: Request,
    verif_hash: Optional[str] = Header(None, alias="verif-hash"),
):
    """Handle Flutterwave webhook events. Verifies the `verif-hash` header
    against `FLW_WEBHOOK_SECRET` (must match the Secret Hash set in the
    Flutterwave dashboard - Settings - Webhooks)."""
    try:
        webhook_secret = os.environ.get("FLW_WEBHOOK_SECRET")
        if not webhook_secret:
            logging.error("FLW_WEBHOOK_SECRET not configured")
            return {"status": "ignored", "reason": "webhook not configured"}

        # Constant-time comparison
        if not verif_hash or not hmac.compare_digest(verif_hash, webhook_secret):
            logging.warning("Invalid Flutterwave webhook signature")
            raise HTTPException(status_code=401, detail="Invalid signature")

        try:
            event_data = await request.json()
        except Exception:
            raise HTTPException(status_code=400, detail="Invalid JSON")

        event = event_data.get("event") or event_data.get("event.type")
        data = event_data.get("data") or {}

        logging.info(f"Flutterwave webhook received: event={event} tx_ref={data.get('tx_ref')}")

        # Log webhook for audit (best-effort)
        try:
            if check_table_exists("webhook_logs"):
                supabase.table("webhook_logs").insert({
                    "provider": "flutterwave",
                    "event": event,
                    "data": data,
                    "created_at": datetime.utcnow().isoformat(),
                }).execute()
        except Exception:
            pass

        # Process charge.completed (Flutterwave's success event)
        if event == "charge.completed":
            tx_ref = data.get("tx_ref")
            flw_id = data.get("id")
            tx_status = (data.get("status") or "").lower()
            if tx_status == "successful" and tx_ref:
                # Re-verify with Flutterwave (don't trust webhook payload alone)
                try:
                    await _flutterwave_verify_and_settle(tx_ref, str(flw_id) if flw_id else None)
                except HTTPException as he:
                    logging.error(f"Webhook settle failed for {tx_ref}: {he.detail}")
                except Exception as ex:
                    logging.error(f"Webhook settle exception for {tx_ref}: {ex}")

        return {"status": "ok"}
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Flutterwave webhook error: {e}")
        # Always return 200 so Flutterwave doesn't retry on transient errors
        return {"status": "ok"}


# =========================== END FLUTTERWAVE BLOCK ===========================



# =============================================================================
# WALLET-BASED BOOKING PAYMENT (POST /api/bookings/{booking_id}/pay-with-wallet)
# =============================================================================

class WalletPaymentResponse(BaseModel):
    status: str
    message: str
    booking_id: int
    amount_paid: float
    new_wallet_balance: float
    new_escrow_balance: float


@api_router.post("/bookings/{booking_id}/pay-with-wallet")
def pay_booking_with_wallet(
    booking_id: int,
    auth_id: str = Query(..., description="Customer's auth_id for authentication")
):
    """
    Pay for a booking using wallet balance (escrow flow).
    - Validates booking belongs to user and status is pending_payment
    - Checks sufficient wallet balance
    - Deducts from available_balance, adds to escrow_balance
    - Creates wallet_transactions records
    - Updates booking status to 'pending' (awaiting provider confirmation)
    - Idempotent: if already paid, returns success without double-charging
    """
    try:
        # 1. Validate booking exists
        if not check_table_exists("bookings"):
            raise HTTPException(status_code=404, detail="Bookings table not found")
        
        booking_response = supabase.table("bookings").select("*").eq("id", booking_id).execute()
        
        if not booking_response.data:
            raise HTTPException(status_code=404, detail="Booking not found")
        
        booking = booking_response.data[0]
        
        # 2. Validate booking belongs to user
        if booking.get("customer_auth_id") != auth_id and not PAY_FOR_OTHER.get():
            raise HTTPException(status_code=403, detail="You can only pay for your own bookings")
        
        # 3. Check if already paid (idempotency)
        current_status = booking.get("status", "")
        payment_status = booking.get("payment_status", "")
        
        # If status is 'pending' (not 'pending_payment'), check if already paid
        # This handles the case where payment_status column doesn't exist
        if current_status == "pending":
            # Check if there's already a payment record for this booking
            if check_table_exists("payments"):
                existing_payment = supabase.table("payments").select("id").eq(
                    "booking_id", booking_id
                ).eq("status", "success").execute()
                if existing_payment.data:
                    # Already paid - return success for idempotency
                    wallet_response = supabase.table("wallets").select("*").eq("user_auth_id", auth_id).execute()
                    wallet = wallet_response.data[0] if wallet_response.data else {"balance": 0, "escrow_balance": 0}
                    return WalletPaymentResponse(
                        status="success",
                        message="Booking already paid",
                        booking_id=booking_id,
                        amount_paid=0,
                        new_wallet_balance=float(wallet.get("balance", 0) or 0),
                        new_escrow_balance=float(wallet.get("escrow_balance", 0) or 0)
                    )
        
        if current_status not in ["pending_payment", "pending"] or payment_status == "paid":
            # Already paid or in invalid state - return success for idempotency
            wallet_response = supabase.table("wallets").select("*").eq("user_auth_id", auth_id).execute()
            wallet = wallet_response.data[0] if wallet_response.data else {"balance": 0, "escrow_balance": 0}
            
            return WalletPaymentResponse(
                status="success",
                message="Booking already paid" if payment_status == "paid" else f"Booking status is {current_status}",
                booking_id=booking_id,
                amount_paid=0,
                new_wallet_balance=float(wallet.get("balance", 0) or 0),
                new_escrow_balance=float(wallet.get("escrow_balance", 0) or 0)
            )
        
        # 4. Calculate total booking amount from booking_services
        total_amount = 0
        if check_table_exists("booking_services"):
            services_response = supabase.table("booking_services").select("price").eq("booking_id", booking_id).execute()
            if services_response.data:
                total_amount = sum(float(svc.get("price", 0) or 0) for svc in services_response.data) + float(booking.get("travel_fee") or 0)
        
        # Fallback to booking total if no services found
        if total_amount == 0:
            total_amount = float(booking.get("total_amount", 0) or 0)
        
        if total_amount <= 0:
            raise HTTPException(status_code=400, detail="Invalid booking amount")
        
        # 5. Get customer wallet
        wallet_response = supabase.table("wallets").select("*").eq("user_auth_id", auth_id).execute()
        
        if not wallet_response.data:
            # No wallet - insufficient funds
            raise HTTPException(
                status_code=402,
                detail={
                    "error": "Insufficient wallet balance",
                    "needed": total_amount,
                    "available": 0,
                    "shortfall": total_amount
                }
            )
        
        wallet = wallet_response.data[0]
        available_balance = float(wallet.get("balance", 0) or 0)
        
        # 6. Check sufficient balance
        if available_balance < total_amount:
            raise HTTPException(
                status_code=402,
                detail={
                    "error": "Insufficient wallet balance",
                    "needed": total_amount,
                    "available": available_balance,
                    "shortfall": total_amount - available_balance
                }
            )
        
        # 7. Check idempotency - prevent double payment for same booking
        payment_ref = f"wallet_booking_{booking_id}"
        if check_table_exists("payments"):
            existing_payment = supabase.table("payments").select("id, reference").eq(
                "booking_id", booking_id
            ).eq("status", "success").eq("payment_provider", "wallet").execute()
            if existing_payment.data:
                logging.info(f"Booking {booking_id} already paid via wallet, returning success")
                return WalletPaymentResponse(
                    status="success",
                    message="Booking already paid",
                    booking_id=booking_id,
                    amount_paid=0,
                    new_wallet_balance=available_balance,
                    new_escrow_balance=float(wallet.get("escrow_balance", 0) or 0)
                )
        
        # 8. Process payment - deduct from available, add to escrow
        reference = f"{payment_ref}_{uuid.uuid4().hex[:8]}"
        new_available = available_balance - total_amount
        current_escrow = float(wallet.get("escrow_balance", 0) or 0)
        new_escrow = current_escrow + total_amount
        
        # Update wallet balances
        supabase.table("wallets").update({
            "balance": new_available,
            "escrow_balance": new_escrow
        }).eq("id", wallet["id"]).execute()
        
        # 9. Create wallet_transactions records with proper DB constraint values
        try:
            if check_table_exists("wallet_transactions"):
                # Single transaction for booking payment (debit from available to escrow)
                supabase.table("wallet_transactions").insert({
                    "user_auth_id": auth_id,
                    "auth_id": auth_id,  # Ensure auth_id is always set
                    "type": "debit",  # DB constraint: 'credit' or 'debit'
                    "direction": "debit",  # lowercase
                    "amount": total_amount,
                    "reference": reference,
                    "booking_id": booking_id,
                    "description": f"Booking payment #{booking_id}",
                    "status": "completed",
                    "created_at": datetime.utcnow().isoformat()
                }).execute()
        except Exception as tx_error:
            # Log but don't fail the payment - wallet was already updated
            logging.warning(f"Failed to log wallet transactions for booking {booking_id}: {str(tx_error)}")
        
        # 10. Update booking status to 'pending' (awaiting provider confirmation)
        # Handle missing columns gracefully
        try:
            supabase.table("bookings").update({
                "status": "pending",
                "payment_status": "paid",
                "payment_reference": reference
            }).eq("id", booking_id).execute()
        except Exception as booking_update_error:
            error_str = str(booking_update_error)
            if "payment_reference" in error_str or "payment_status" in error_str:
                # Columns don't exist, try minimal update
                logging.warning(f"Some payment columns missing, updating status only: {error_str}")
                try:
                    supabase.table("bookings").update({
                        "status": "pending"
                    }).eq("id", booking_id).execute()
                except Exception as minimal_error:
                    logging.error(f"Failed to update booking status: {minimal_error}")
                    raise
            else:
                raise
        
        # 11. Create payment record for idempotency tracking
        if check_table_exists("payments"):
            supabase.table("payments").insert({
                "reference": reference,
                "email": booking.get("customer_email", ""),
                "amount": total_amount,
                "purpose": "booking_payment",
                "payment_provider": "wallet",
                "booking_id": booking_id,
                "status": "success",
                "processed": True,
                "created_at": datetime.utcnow().isoformat(),
                "processed_at": datetime.utcnow().isoformat()
            }).execute()
        
        logging.info(f"Wallet payment successful: booking {booking_id}, amount {total_amount}, ref {reference}")
        
        return WalletPaymentResponse(
            status="success",
            message="Payment successful. Booking confirmed.",
            booking_id=booking_id,
            amount_paid=total_amount,
            new_wallet_balance=new_available,
            new_escrow_balance=new_escrow
        )
        
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Wallet payment error for booking {booking_id}: {str(e)}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Payment processing failed: {str(e)}"
        )


@api_router.get("/wallet/me")
def get_my_wallet(auth_id: str = Query(..., description="User's auth_id")):
    """Get current user's wallet with balances"""
    try:
        wallet_response = supabase.table("wallets").select("*").eq("user_auth_id", auth_id).execute()
        
        if wallet_response.data:
            wallet = wallet_response.data[0]
            return {
                "available_balance": wallet.get("balance", 0),
                "escrow_balance": wallet.get("escrow_balance", 0),
                "total_balance": (wallet.get("balance", 0) or 0) + (wallet.get("escrow_balance", 0) or 0)
            }
        else:
            return {
                "available_balance": 0,
                "escrow_balance": 0,
                "total_balance": 0
            }
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to fetch wallet: {str(e)}"
        )


@api_router.get("/wallet/transactions")
def get_wallet_transactions(
    auth_id: str = Query(..., description="User's auth_id (UUID) - the wallet owner"),
    limit: int = Query(50, ge=1, le=100),
    category: Optional[str] = Query(None, description="Optional filter by category: TOPUP, ESCROW_HOLD, ESCROW_RELEASE, REFUND, WITHDRAWAL, PAYOUT")
):
    """
    Get user's wallet transaction history (normalized, newest first).

    Same endpoint for both customers and providers. Returns normalized fields:
    id, type, direction (UPPER), amount, description, created_at, booking_id,
    reference, status, raw_type.
    """
    try:
        if not check_table_exists("wallet_transactions"):
            logging.info("wallet_transactions table does not exist")
            return []

        _repair_missing_earnings_rows(auth_id)

        # Query by auth_id - the wallet owner field.
        # We fetch a bit more than `limit` in case the auth_id column is sparse
        # and we need to fall back to user_auth_id.
        raw_rows = []
        try:
            response = supabase.table("wallet_transactions").select("*").eq(
                "auth_id", auth_id
            ).order("created_at", desc=True).limit(limit).execute()
            raw_rows = response.data or []
            logging.info(f"Found {len(raw_rows)} transactions for auth_id: {auth_id}")
        except Exception as e:
            logging.warning(f"auth_id query failed, trying user_auth_id: {e}")

        if not raw_rows:
            try:
                response = supabase.table("wallet_transactions").select("*").eq(
                    "user_auth_id", auth_id
                ).order("created_at", desc=True).limit(limit).execute()
                raw_rows = response.data or []
            except Exception as e2:
                logging.error(f"Both auth_id and user_auth_id queries failed: {e2}")
                return []

        # Normalize each row to a stable response shape
        normalized = [normalize_transaction(r) for r in raw_rows]

        # Optional category filter
        if category:
            cat_upper = category.upper()
            normalized = [t for t in normalized if t.get("type") == cat_upper]

        # Ensure sort newest-first (defensive; DB already orders)
        normalized.sort(key=lambda t: t.get("created_at") or "", reverse=True)
        return normalized

    except Exception as e:
        logging.error(f"Failed to fetch transactions: {str(e)}")
        return []


@api_router.get("/wallet/me/computed")
def get_my_wallet_computed(auth_id: str = Query(..., description="User's auth_id (UUID)")):
    """
    Diagnostic endpoint: returns wallet balance computed from wallet_transactions.
    Does NOT modify any stored balance.

    Useful for verifying that stored balances match transaction history.
    Returns both the stored values and the computed values for comparison.
    """
    try:
        # Stored values
        stored = {"available_balance": 0.0, "escrow_balance": 0.0}
        try:
            wallet_response = supabase.table("wallets").select("*").eq(
                "user_auth_id", auth_id
            ).execute()
            if wallet_response.data:
                w = wallet_response.data[0]
                stored["available_balance"] = float(
                    w.get("balance") if w.get("balance") is not None else (w.get("available_balance") or 0)
                )
                stored["escrow_balance"] = float(w.get("escrow_balance") or 0)
        except Exception as e:
            logging.warning(f"Failed to fetch stored wallet for {auth_id}: {e}")

        # Compute from transactions
        computed = {"available_balance": 0.0, "escrow_balance": 0.0, "total_credits": 0.0, "total_debits": 0.0}
        if check_table_exists("wallet_transactions"):
            rows = []
            try:
                resp = supabase.table("wallet_transactions").select("*").eq(
                    "auth_id", auth_id
                ).execute()
                rows = resp.data or []
            except Exception:
                pass
            if not rows:
                try:
                    resp = supabase.table("wallet_transactions").select("*").eq(
                        "user_auth_id", auth_id
                    ).execute()
                    rows = resp.data or []
                except Exception:
                    pass

            computed = compute_wallet_balance_from_tx(rows)

        delta_available = round(stored["available_balance"] - computed["available_balance"], 2)
        delta_escrow = round(stored["escrow_balance"] - computed["escrow_balance"], 2)

        return {
            "auth_id": auth_id,
            "stored": {
                "available_balance": round(stored["available_balance"], 2),
                "escrow_balance": round(stored["escrow_balance"], 2),
                "total_balance": round(stored["available_balance"] + stored["escrow_balance"], 2),
            },
            "computed": computed,
            "delta": {
                "available_balance": delta_available,
                "escrow_balance": delta_escrow,
                "in_sync": delta_available == 0 and delta_escrow == 0,
            }
        }
    except Exception as e:
        logging.error(f"Wallet computed check failed for {auth_id}: {e}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to compute wallet: {str(e)}"
        )


@api_router.post("/admin/wallet/recalculate")
def admin_recalculate_wallet(
    auth_id: str = Query(..., description="User's auth_id (UUID) to recalc"),
    apply: bool = Query(False, description="Set true to apply changes; false = dry-run"),
    x_admin_key: str = Header(None, alias="X-ADMIN-KEY")
):
    """
    Admin tool: recompute wallet balance from wallet_transactions and (optionally)
    update the stored wallet row. Protected by X-ADMIN-KEY.

    - apply=false (default): dry-run, returns proposed values, no DB writes.
    - apply=true: updates wallets row to match computed values.

    Safety:
      * Only touches the single wallet identified by auth_id.
      * Never deletes transactions.
      * Logs an ADJUSTMENT wallet_transactions row when applying changes,
        so the audit trail stays intact.
    """
    try:
        admin_key = os.environ.get("ADMIN_DASH_KEY")
        if not admin_key:
            raise HTTPException(status_code=503, detail="ADMIN_DASH_KEY not configured")
        if not x_admin_key or x_admin_key != admin_key:
            raise HTTPException(status_code=401, detail="Invalid or missing admin key")

        # Load stored wallet
        wallet_response = supabase.table("wallets").select("*").eq(
            "user_auth_id", auth_id
        ).execute()
        if not wallet_response.data:
            raise HTTPException(status_code=404, detail="Wallet not found")
        wallet = wallet_response.data[0]

        stored_available = float(
            wallet.get("available_balance") if wallet.get("available_balance") is not None else (wallet.get("balance") or 0)
        )
        stored_escrow = float(wallet.get("escrow_balance") or 0)

        # Compute from transactions
        if not check_table_exists("wallet_transactions"):
            raise HTTPException(status_code=503, detail="wallet_transactions table not found")

        rows = []
        try:
            resp = supabase.table("wallet_transactions").select("*").eq(
                "auth_id", auth_id
            ).execute()
            rows = resp.data or []
        except Exception:
            pass
        if not rows:
            try:
                resp = supabase.table("wallet_transactions").select("*").eq(
                    "user_auth_id", auth_id
                ).execute()
                rows = resp.data or []
            except Exception:
                pass

        computed = compute_wallet_balance_from_tx(rows)
        new_available = computed["available_balance"]
        new_escrow = computed["escrow_balance"]

        delta_available = round(new_available - stored_available, 2)
        delta_escrow = round(new_escrow - stored_escrow, 2)

        result = {
            "auth_id": auth_id,
            "stored": {
                "available_balance": round(stored_available, 2),
                "escrow_balance": round(stored_escrow, 2),
            },
            "computed": computed,
            "delta": {
                "available_balance": delta_available,
                "escrow_balance": delta_escrow,
            },
            "applied": False,
        }

        if not apply:
            return result

        if delta_available == 0 and delta_escrow == 0:
            result["applied"] = True
            result["message"] = "Already in sync; no changes applied"
            return result

        # Apply changes - update wallet row
        update_data = {}
        if wallet.get("available_balance") is not None:
            update_data["available_balance"] = new_available
        # Always update legacy `balance` column too if it exists
        if "balance" in wallet:
            update_data["balance"] = new_available
        if wallet.get("escrow_balance") is not None or new_escrow > 0:
            update_data["escrow_balance"] = new_escrow

        supabase.table("wallets").update(update_data).eq("id", wallet["id"]).execute()

        # Audit trail: insert an ADJUSTMENT transaction if there was a delta
        try:
            if delta_available != 0:
                supabase.table("wallet_transactions").insert({
                    "user_auth_id": auth_id,
                    "auth_id": auth_id,
                    "type": "credit" if delta_available > 0 else "debit",
                    "direction": "credit" if delta_available > 0 else "debit",
                    "amount": abs(delta_available),
                    "reference": f"adjust_{uuid.uuid4().hex[:12]}",
                    "description": f"Admin wallet recalc adjustment (available): {CURRENCY}{delta_available:+,.2f}",
                    "status": "completed",
                    "created_at": datetime.utcnow().isoformat(),
                    "metadata": {"category": "ADJUSTMENT", "reason": "admin_recalculate"}
                }).execute()
        except Exception as audit_err:
            logging.warning(f"Failed to log adjustment transaction: {audit_err}")

        result["applied"] = True
        result["message"] = f"Wallet recalculated. Available {stored_available:.2f} -> {new_available:.2f}, Escrow {stored_escrow:.2f} -> {new_escrow:.2f}"
        return result

    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Admin wallet recalculate failed: {e}")
        raise HTTPException(status_code=500, detail=f"Recalc failed: {str(e)}")




@api_router.post("/wallet/transactions/backfill")
def backfill_transaction_auth_ids():
    """
    Safe backfill: Set auth_id for transactions where it's NULL.
    Does NOT change any balances - only fills missing auth_id for history display.
    
    Logic:
    - Provider credits (earnings): auth_id = provider_auth_id from booking
    - Customer debits: auth_id = customer_auth_id from booking
    - Customer credits (refunds): auth_id = customer_auth_id from booking
    """
    try:
        if not check_table_exists("wallet_transactions"):
            return {"status": "error", "message": "wallet_transactions table not found"}
        
        stats = {
            "before": {"null_auth_id": 0, "has_auth_id": 0},
            "after": {"null_auth_id": 0, "has_auth_id": 0},
            "updated": 0,
            "errors": []
        }
        
        # Count before
        all_txs = supabase.table("wallet_transactions").select("id, auth_id, user_auth_id, booking_id, direction, description").execute()
        for tx in all_txs.data or []:
            if tx.get("auth_id"):
                stats["before"]["has_auth_id"] += 1
            else:
                stats["before"]["null_auth_id"] += 1
        
        # Find transactions with NULL auth_id but have booking_id
        null_auth_txs = [tx for tx in (all_txs.data or []) if not tx.get("auth_id") and tx.get("booking_id")]
        
        for tx in null_auth_txs:
            booking_id = tx.get("booking_id")
            try:
                # Get booking to find provider_id and customer_auth_id
                booking = supabase.table("bookings").select("provider_id, customer_auth_id").eq("id", booking_id).execute()
                if not booking.data:
                    continue
                
                booking_data = booking.data[0]
                provider_id = booking_data.get("provider_id")
                customer_auth_id = booking_data.get("customer_auth_id")
                
                # Determine the correct auth_id based on transaction type
                new_auth_id = None
                description = (tx.get("description") or "").lower()
                direction = tx.get("direction", "").lower()
                
                # Provider earnings: direction=credit and description contains "earnings"
                if direction == "credit" and "earnings" in description:
                    new_auth_id = provider_id
                # Customer transactions (debits, escrow holds, refunds)
                elif customer_auth_id:
                    new_auth_id = customer_auth_id
                # Fallback: use user_auth_id if available
                elif tx.get("user_auth_id"):
                    new_auth_id = tx.get("user_auth_id")
                
                if new_auth_id:
                    supabase.table("wallet_transactions").update({
                        "auth_id": new_auth_id
                    }).eq("id", tx["id"]).execute()
                    stats["updated"] += 1
                    
            except Exception as e:
                stats["errors"].append(f"tx {tx.get('id')}: {str(e)}")
        
        # Also backfill from user_auth_id where auth_id is NULL
        for tx in (all_txs.data or []):
            if not tx.get("auth_id") and tx.get("user_auth_id"):
                try:
                    supabase.table("wallet_transactions").update({
                        "auth_id": tx["user_auth_id"]
                    }).eq("id", tx["id"]).execute()
                    stats["updated"] += 1
                except Exception as e:
                    stats["errors"].append(f"tx {tx.get('id')}: {str(e)}")
        
        # Count after
        all_txs_after = supabase.table("wallet_transactions").select("id, auth_id").execute()
        for tx in all_txs_after.data or []:
            if tx.get("auth_id"):
                stats["after"]["has_auth_id"] += 1
            else:
                stats["after"]["null_auth_id"] += 1
        
        return {
            "status": "success",
            "message": f"Backfill complete. Updated {stats['updated']} rows.",
            "stats": stats
        }
        
    except Exception as e:
        logging.error(f"Backfill failed: {str(e)}")
        return {"status": "error", "message": str(e)}


# ==================== WITHDRAWAL REQUEST ENDPOINTS (Phase A) ====================

# ==================== PHASE 7 - WITHDRAWAL FEE SETTINGS ==================

DEFAULT_WITHDRAWAL_FEE_SETTINGS = {
    "enabled": True,
    "fee_percentage": 0.0,
    "fee_flat": 0.0,                      # fixed fee per withdrawal (e.g. 100 = 100 naira)
    "booking_commission_percentage": 0.0, # platform cut of each completed booking
    "vat_enabled": False,                 # VAT on iStylist's own fee (commission) only
    "vat_percentage": 7.5,
    "vat_mode": "inclusive",              # inclusive: fee already contains VAT | added: VAT charged on top of the fee
    "min_withdrawal": 0.0,
    "max_withdrawal": None,
    "currency": "NGN",
}


def _load_withdrawal_fee_settings() -> dict:
    """
    Read the 'withdrawal_fee' row from app_settings. Falls back to safe
    defaults (zero fee, no min/max) if the table or row is missing — so
    the existing withdrawal flow never breaks on un-migrated environments.
    """
    try:
        res = supabase.table("app_settings").select("value").eq("key", "withdrawal_fee").limit(1).execute()
        if res.data and isinstance(res.data[0].get("value"), dict):
            merged = dict(DEFAULT_WITHDRAWAL_FEE_SETTINGS)
            merged.update(res.data[0]["value"])
            return merged
    except Exception as e:
        logging.warning(f"[settings] withdrawal_fee load failed (using defaults): {e}")
    return dict(DEFAULT_WITHDRAWAL_FEE_SETTINGS)


class FinancialSettingsUpdate(BaseModel):
    fee_percentage: Optional[float] = None
    fee_flat: Optional[float] = None
    booking_commission_percentage: Optional[float] = None
    min_withdrawal: Optional[float] = None
    max_withdrawal: Optional[float] = None  # use 0/null to disable
    enabled: Optional[bool] = None
    shop_commission_percentage: Optional[float] = None
    vat_enabled: Optional[bool] = None
    vat_percentage: Optional[float] = None
    vat_mode: Optional[str] = None


class PlatformReferralSettingUpdate(BaseModel):
    referral_type: str
    recipient_type: str
    reward_type: str
    reward_value: float
    currency: str = "NGN"
    pending_days: int = 0
    is_active: bool = True


REFERRAL_TYPES = {
    "provider_shop": "Provider Shop Referral",
    "provider_service": "Provider Service Referral",
    "user_referral": "User Referral",
}
REFERRAL_STATUSES = {"pending", "available", "paid", "cancelled", "reversed"}


def _require_admin_key(x_admin_key: Optional[str]):
    admin_dash_key = os.environ.get("ADMIN_DASH_KEY", "")
    if not x_admin_key or x_admin_key != admin_dash_key:
        raise HTTPException(status_code=401, detail="Invalid or missing admin key")


def _validate_referral_setting(payload: PlatformReferralSettingUpdate):
    if payload.referral_type not in REFERRAL_TYPES:
        raise HTTPException(status_code=400, detail="Unsupported referral_type")
    if payload.recipient_type not in {"provider", "user"}:
        raise HTTPException(status_code=400, detail="recipient_type must be provider or user")
    if payload.reward_type not in {"percentage", "fixed"}:
        raise HTTPException(status_code=400, detail="reward_type must be percentage or fixed")
    if payload.reward_type == "percentage" and not 0 <= payload.reward_value <= 100:
        raise HTTPException(status_code=400, detail="Percentage reward must be between 0 and 100")
    if payload.reward_type == "fixed" and payload.reward_value < 0:
        raise HTTPException(status_code=400, detail="Fixed reward must be >= 0")
    if payload.pending_days < 0:
        raise HTTPException(status_code=400, detail="pending_days must be >= 0")


def _referral_attribution(earning: dict):
    """Enrich an earning without using order-level provider ownership."""
    result = dict(earning)
    order_item_id = earning.get("order_item_id")
    listing_id = earning.get("listing_id")
    order_id = earning.get("order_id")
    if order_id:
        for table in ("orders", "shop_orders"):
            try:
                order = (supabase.table(table).select("*").eq("id", order_id).limit(1).execute().data or [None])[0]
                if order:
                    result["order"] = order
                    result["customer_auth_id"] = order.get("customer_auth_id") or order.get("customer_id")
                    break
            except Exception:
                continue
    if order_item_id:
        for table in ("order_items", "shop_order_items"):
            try:
                item = (supabase.table(table).select("*").eq("id", order_item_id).limit(1).execute().data or [None])[0]
                if item:
                    result["order_item"] = item
                    listing_id = listing_id or item.get("listing_id")
                    result["product_id"] = result.get("product_id") or item.get("product_id")
                    break
            except Exception:
                continue
    if listing_id:
        result["listing_id"] = listing_id
        try:
            listing = (supabase.table("product_listings").select("*").eq("id", listing_id).limit(1).execute().data or [None])[0]
            if listing:
                result["listing"] = listing
                result["product_id"] = result.get("product_id") or listing.get("product_id")
                seller_id = listing.get("shop_seller_id") or listing.get("seller_id")
                if seller_id:
                    seller = (supabase.table("shop_sellers").select("*").eq("id", seller_id).limit(1).execute().data or [None])[0]
                    if seller:
                        result["provider_auth_id"] = seller.get("provider_auth_id") or seller.get("auth_id")
        except Exception:
            pass
    return result


@api_router.get("/admin/referrals/settings")
def admin_get_referral_settings(
    x_admin_key: Optional[str] = Header(None, alias="X-ADMIN-KEY"),
):
    _require_admin_key(x_admin_key)
    try:
        rows = supabase.table("platform_referral_settings").select("*").order("referral_type").order("updated_at", desc=True).execute().data or []
    except Exception as exc:
        logging.error(f"[admin/referrals/settings] read failed: {exc}")
        raise HTTPException(status_code=503, detail="platform_referral_settings table is not available")
    latest = {}
    for row in rows:
        latest.setdefault(row.get("referral_type"), row)
    return {"settings": [latest.get(referral_type) for referral_type in REFERRAL_TYPES]}


@api_router.put("/admin/referrals/settings/{referral_type}")
def admin_update_referral_setting(
    referral_type: str,
    payload: PlatformReferralSettingUpdate,
    x_admin_key: Optional[str] = Header(None, alias="X-ADMIN-KEY"),
):
    _require_admin_key(x_admin_key)
    if referral_type != payload.referral_type:
        raise HTTPException(status_code=400, detail="referral_type does not match the URL")
    _validate_referral_setting(payload)
    now = datetime.now(timezone.utc).isoformat()
    values = payload.model_dump() if hasattr(payload, "model_dump") else payload.dict()
    values["updated_at"] = now
    try:
        existing = supabase.table("platform_referral_settings").select("id").eq("referral_type", referral_type).order("updated_at", desc=True).limit(1).execute().data or []
        # Retire older rows first so there is one active configuration per program.
        supabase.table("platform_referral_settings").update({"is_active": False, "updated_at": now}).eq("referral_type", referral_type).execute()
        if existing:
            row = supabase.table("platform_referral_settings").update(values).eq("id", existing[0]["id"]).execute().data
        else:
            values["created_at"] = now
            row = supabase.table("platform_referral_settings").insert(values).execute().data
        return {"setting": (row or [values])[0]}
    except Exception as exc:
        logging.error(f"[admin/referrals/settings] update failed: {exc}")
        raise HTTPException(status_code=500, detail="Unable to save referral setting")


@api_router.get("/admin/referrals/earnings")
def admin_list_referral_earnings(
    referral_type: Optional[str] = Query(None),
    recipient_type: Optional[str] = Query(None),
    status_filter: Optional[str] = Query(None),
    start_date: Optional[str] = Query(None),
    end_date: Optional[str] = Query(None),
    recipient: Optional[str] = Query(None),
    order_booking_id: Optional[str] = Query(None),
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
    x_admin_key: Optional[str] = Header(None, alias="X-ADMIN-KEY"),
):
    _require_admin_key(x_admin_key)
    try:
        query = supabase.table("platform_referral_earnings").select("*").order("created_at", desc=True)
        if referral_type:
            query = query.eq("referral_type", referral_type)
        if recipient_type:
            query = query.eq("recipient_type", recipient_type)
        if status_filter:
            if status_filter not in REFERRAL_STATUSES:
                raise HTTPException(status_code=400, detail="Invalid referral earning status")
            query = query.eq("status", status_filter)
        if recipient:
            query = query.ilike("recipient_auth_id", f"%{recipient}%")
        if start_date:
            query = query.gte("created_at", start_date)
        if end_date:
            query = query.lte("created_at", f"{end_date}T23:59:59.999999+00:00")
        if order_booking_id:
            if not order_booking_id.isdigit():
                return {"earnings": [], "count": 0}
            query = query.or_(f"order_id.eq.{order_booking_id},booking_id.eq.{order_booking_id}")
        rows = query.range(offset, offset + limit - 1).execute().data or []
        return {"earnings": [_referral_attribution(row) for row in rows], "count": len(rows)}
    except HTTPException:
        raise
    except Exception as exc:
        logging.error(f"[admin/referrals/earnings] read failed: {exc}")
        raise HTTPException(status_code=503, detail="platform_referral_earnings table is not available")


@api_router.get("/admin/referrals/earnings/{earning_id}")
def admin_get_referral_earning(
    earning_id: int,
    x_admin_key: Optional[str] = Header(None, alias="X-ADMIN-KEY"),
):
    _require_admin_key(x_admin_key)
    try:
        rows = supabase.table("platform_referral_earnings").select("*").eq("id", earning_id).limit(1).execute().data or []
        if not rows:
            raise HTTPException(status_code=404, detail="Referral earning not found")
        return {"earning": _referral_attribution(rows[0])}
    except HTTPException:
        raise
    except Exception as exc:
        logging.error(f"[admin/referrals/earnings/{earning_id}] read failed: {exc}")
        raise HTTPException(status_code=503, detail="Unable to load referral earning")


@api_router.get("/settings/withdrawal-fee")
def get_withdrawal_fee_public():
    """
    Public, read-only fee config for the provider withdrawal screen so it
    can render a live fee preview. Returns only display-safe fields.
    """
    s = _load_withdrawal_fee_settings()
    return {
        "fee_percentage": float(s.get("fee_percentage") or 0),
        "fee_flat": float(s.get("fee_flat") or 0),
        "min_withdrawal": float(s.get("min_withdrawal") or 0),
        "max_withdrawal": (
            float(s["max_withdrawal"]) if s.get("max_withdrawal") not in (None, "", "null") else None
        ),
        "currency": s.get("currency") or "NGN",
    }


@api_router.get("/admin/settings/financial")
def admin_get_financial_settings(
    x_admin_key: Optional[str] = Header(None, alias="X-ADMIN-KEY"),
):
    """Admin view of financial settings (currently: withdrawal fee config)."""
    admin_dash_key = os.environ.get("ADMIN_DASH_KEY", "")
    if not x_admin_key or x_admin_key != admin_dash_key:
        raise HTTPException(status_code=401, detail="Invalid or missing admin key")
    settings = _load_withdrawal_fee_settings()
    return {"withdrawal_fee": settings, "shop": {"commission_percentage": float(settings.get("shop_commission_percentage") or 0)}}


@api_router.put("/admin/settings/financial")
def admin_update_financial_settings(
    payload: FinancialSettingsUpdate,
    x_admin_key: Optional[str] = Header(None, alias="X-ADMIN-KEY"),
):
    """Update withdrawal fee + min/max settings. Validates inputs."""
    admin_dash_key = os.environ.get("ADMIN_DASH_KEY", "")
    if not x_admin_key or x_admin_key != admin_dash_key:
        raise HTTPException(status_code=401, detail="Invalid or missing admin key")

    current = _load_withdrawal_fee_settings()
    updated = dict(current)

    if payload.fee_percentage is not None:
        if payload.fee_percentage < 0 or payload.fee_percentage > 100:
            raise HTTPException(status_code=400, detail="fee_percentage must be between 0 and 100")
        updated["fee_percentage"] = float(payload.fee_percentage)
    if payload.fee_flat is not None:
        if payload.fee_flat < 0:
            raise HTTPException(status_code=400, detail="fee_flat must be >= 0")
        updated["fee_flat"] = float(payload.fee_flat)
    if payload.booking_commission_percentage is not None:
        if payload.booking_commission_percentage < 0 or payload.booking_commission_percentage > 100:
            raise HTTPException(status_code=400, detail="booking_commission_percentage must be between 0 and 100")
        updated["booking_commission_percentage"] = float(payload.booking_commission_percentage)
    if payload.min_withdrawal is not None:
        if payload.min_withdrawal < 0:
            raise HTTPException(status_code=400, detail="min_withdrawal must be >= 0")
        updated["min_withdrawal"] = float(payload.min_withdrawal)
    if payload.max_withdrawal is not None:
        # 0 means "no maximum"
        if payload.max_withdrawal < 0:
            raise HTTPException(status_code=400, detail="max_withdrawal must be >= 0")
        updated["max_withdrawal"] = float(payload.max_withdrawal) if payload.max_withdrawal > 0 else None
    if payload.enabled is not None:
        updated["enabled"] = bool(payload.enabled)
    if payload.shop_commission_percentage is not None:
        if payload.shop_commission_percentage < 0 or payload.shop_commission_percentage > 100:
            raise HTTPException(status_code=400, detail="shop_commission_percentage must be between 0 and 100")
        updated["shop_commission_percentage"] = float(payload.shop_commission_percentage)
    if payload.vat_enabled is not None:
        updated["vat_enabled"] = bool(payload.vat_enabled)
    if payload.vat_percentage is not None:
        if payload.vat_percentage < 0 or payload.vat_percentage > 30:
            raise HTTPException(status_code=400, detail="vat_percentage must be between 0 and 30")
        updated["vat_percentage"] = float(payload.vat_percentage)
    if payload.vat_mode is not None:
        if payload.vat_mode not in ("inclusive", "added"):
            raise HTTPException(status_code=400, detail="vat_mode must be 'inclusive' or 'added'")
        updated["vat_mode"] = payload.vat_mode

    # Cross-field validation
    if (updated.get("max_withdrawal") is not None
            and updated["max_withdrawal"] > 0
            and updated["max_withdrawal"] < (updated.get("min_withdrawal") or 0)):
        raise HTTPException(
            status_code=400,
            detail="max_withdrawal cannot be less than min_withdrawal",
        )

    try:
        # Upsert into app_settings
        existing = supabase.table("app_settings").select("key").eq("key", "withdrawal_fee").limit(1).execute()
        row = {
            "key": "withdrawal_fee",
            "value": updated,
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }
        if existing.data:
            supabase.table("app_settings").update(row).eq("key", "withdrawal_fee").execute()
        else:
            supabase.table("app_settings").insert(row).execute()
    except Exception as e:
        msg = str(e).lower()
        if "app_settings" in msg or "does not exist" in msg:
            raise HTTPException(
                status_code=503,
                detail="app_settings table missing. Apply phase7_withdrawal_fees.sql migration.",
            )
        logging.error(f"[settings] update failed: {e}")
        raise HTTPException(status_code=500, detail=str(e))

    return {"ok": True, "withdrawal_fee": updated}


@api_router.post("/withdrawals/request")
async def request_withdrawal(
    request_data: WithdrawalRequestCreate,
    auth_id: str = Query(..., description="Provider's auth_id (UUID)")
):
    """
    Provider requests a withdrawal from their available balance.
    - Creates withdrawal_request row with status='pending'
    - Logs a wallet_transaction (NO balance deduction yet)
    - Admin will approve/reject later
    """
    try:
        # 1. Validate the withdrawal_requests table exists
        if not check_table_exists("withdrawal_requests"):
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Withdrawal service not available. Please contact support."
            )
        
        # Phase 6 - KYC enforcement gate. Reject any withdrawal request from
        # a provider whose KYC is not VERIFIED. We DO NOT touch the rest of
        # the withdrawal flow (balance math, ledger entries, approval flow).
        try:
            kyc_check = supabase.table("kyc_submissions").select("status").eq(
                "user_auth_id", auth_id
            ).limit(1).execute()
            kyc_status_value = (kyc_check.data[0]["status"] if kyc_check.data else None)
        except Exception as kyc_err:
            # If the table doesn't exist (migration not run), treat as not verified.
            logging.warning(f"[withdrawal] kyc check failed (treating as not_verified): {kyc_err}")
            kyc_status_value = None
        if kyc_status_value != "verified":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail={
                    "error": "kyc_required",
                    "kyc_status": kyc_status_value or "not_submitted",
                    "message": "Complete KYC verification before requesting payouts.",
                }
            )

        # 2. Get provider's wallet
        wallet_response = supabase.table("wallets").select("*").eq("user_auth_id", auth_id).execute()
        
        if not wallet_response.data:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Wallet not found. Please ensure you have a wallet set up."
            )
        
        wallet = wallet_response.data[0]
        # Use available_balance if exists, fallback to balance
        available_balance = float((wallet.get("balance") if wallet.get("balance") is not None else wallet.get("available_balance")) or 0)
        
        # 3. Validate amount
        if request_data.amount <= 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Withdrawal amount must be greater than 0"
            )

        # Phase 7 - load admin-configured fee settings & enforce min/max + compute
        # gross/fee/net SERVER-SIDE. Frontend values are display-only; the
        # database is the source of truth. We DO NOT change the wallet ledger:
        # the existing 'amount' field still represents the GROSS amount that
        # will be debited from the wallet on approval.
        fee_settings = _load_withdrawal_fee_settings()
        fee_percentage = float(fee_settings.get("fee_percentage") or 0)
        fee_flat = float(fee_settings.get("fee_flat") or 0)
        min_withdrawal = float(fee_settings.get("min_withdrawal") or 0)
        max_withdrawal_raw = fee_settings.get("max_withdrawal")
        max_withdrawal = float(max_withdrawal_raw) if max_withdrawal_raw not in (None, "", "null") else None

        if min_withdrawal > 0 and request_data.amount < min_withdrawal:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail={
                    "error": "below_minimum",
                    "min_withdrawal": min_withdrawal,
                    "requested": request_data.amount,
                    "message": f"Minimum withdrawal amount is {CURRENCY}{min_withdrawal:,.2f}",
                }
            )
        if max_withdrawal is not None and max_withdrawal > 0 and request_data.amount > max_withdrawal:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail={
                    "error": "above_maximum",
                    "max_withdrawal": max_withdrawal,
                    "requested": request_data.amount,
                    "message": f"Maximum withdrawal amount is {CURRENCY}{max_withdrawal:,.2f}",
                }
            )

        gross_amount = round(float(request_data.amount), 2)
        fee_amount = round(min(gross_amount, gross_amount * (fee_percentage / 100.0) + fee_flat), 2)
        net_amount = round(gross_amount - fee_amount, 2)
        if net_amount < 0:
            net_amount = 0.0
        
        if available_balance < request_data.amount:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail={
                    "error": "Insufficient balance",
                    "available": available_balance,
                    "requested": request_data.amount,
                    "shortfall": request_data.amount - available_balance
                }
            )
        
        # 3b. Pay only to the saved, bank-verified payout account when one exists
        # (so a typed or tampered destination can never be used).
        _dest_bank = request_data.bank_name.strip()
        _dest_name = request_data.account_name.strip()
        _dest_number = request_data.account_number
        try:
            _pa = supabase.table("payout_accounts").select("bank_name,account_name,account_number").eq("auth_id", auth_id).limit(1).execute().data or []
            if _pa:
                _dest_bank, _dest_name, _dest_number = _pa[0]["bank_name"], _pa[0]["account_name"], _pa[0]["account_number"]
        except Exception as _pe:
            logging.warning("[withdrawal] payout_accounts lookup skipped: %s", _pe)

        # 4. Validate account number (10 digits for Nigerian banks)
        if not _dest_number.isdigit() or len(_dest_number) != 10:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Account number must be exactly 10 digits"
            )
        
        # 5. Create withdrawal request (Phase 7 - persist gross/fee/net)
        withdrawal_ref = f"withdraw_req_{uuid.uuid4().hex[:12]}"
        withdrawal_data = {
            "provider_auth_id": auth_id,
            "amount": gross_amount,            # existing column = GROSS (wallet debit on approval)
            "gross_amount": gross_amount,      # Phase 7 explicit gross
            "fee_amount": fee_amount,          # Phase 7 platform fee
            "net_amount": net_amount,          # Phase 7 amount provider receives
            "currency": "NGN",
            "bank_name": _dest_bank,
            "account_name": _dest_name,
            "account_number": _dest_number,
            "status": "pending",
            "note": request_data.note
        }
        
        # Try with new columns; fall back to legacy schema if migration not applied.
        try:
            withdrawal_result = supabase.table("withdrawal_requests").insert(withdrawal_data).execute()
        except Exception as insert_err:
            msg = str(insert_err).lower()
            if "gross_amount" in msg or "fee_amount" in msg or "net_amount" in msg or "column" in msg:
                logging.warning("[withdrawal] fee columns missing; inserting legacy payload (apply phase7 migration)")
                legacy_payload = {k: v for k, v in withdrawal_data.items()
                                  if k not in ("gross_amount", "fee_amount", "net_amount")}
                withdrawal_result = supabase.table("withdrawal_requests").insert(legacy_payload).execute()
            else:
                raise
        
        if not withdrawal_result.data:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Failed to create withdrawal request"
            )
        
        withdrawal_record = withdrawal_result.data[0]
        try:
            from admin_alerts_routes import add_admin_alert
            add_admin_alert(supabase, "withdrawal", "Withdrawal request", f"A withdrawal of ₦{float(withdrawal_data.get('net_amount') or withdrawal_data.get('amount') or 0):,.0f} needs payout.", "/admin/withdrawals")
        except Exception:
            pass
        
        # 6. Log transaction (NO balance change - just for history)
        if check_table_exists("wallet_transactions"):
            try:
                supabase.table("wallet_transactions").insert({
                    "user_auth_id": auth_id,
                    "auth_id": auth_id,
                    "type": "debit",  # Will be a debit when approved
                    "direction": "debit",
                    "amount": request_data.amount,
                    "reference": withdrawal_ref,
                    "description": f"Withdrawal request submitted - {CURRENCY}{request_data.amount:,.2f}",
                    "status": "pending",
                    "created_at": datetime.utcnow().isoformat(),
                    "metadata": {
                        "withdrawal_request_id": withdrawal_record["id"],
                        "bank_name": _dest_bank,
                        "account_number_last4": _dest_number[-4:]
                    }
                }).execute()
            except Exception as tx_error:
                logging.warning(f"Failed to log withdrawal request transaction: {tx_error}")
        
        logging.info(f"Withdrawal request created: {withdrawal_record['id']} for provider {auth_id}, amount {request_data.amount}")
        
        # Create notification for provider confirming withdrawal request
        await create_notification(
            recipient_auth_id=auth_id,
            notification_type="withdrawal_requested",
            title="Withdrawal Request Submitted",
            message=f"Your withdrawal request for {CURRENCY}{request_data.amount:,.2f} has been submitted and is pending admin review",
            metadata={
                "withdrawal_id": withdrawal_record["id"],
                "amount": request_data.amount
            }
        )
        
        return {
            "ok": True,
            "withdrawal_request_id": withdrawal_record["id"],
            "status": "pending",
            "gross_amount": gross_amount,
            "fee_amount": fee_amount,
            "net_amount": net_amount,
            "message": "Withdrawal request submitted successfully. Admin will review shortly."
        }
        
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Withdrawal request failed: {str(e)}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to create withdrawal request: {str(e)}"
        )


@api_router.get("/withdrawals/me")
def get_my_withdrawal_requests(
    auth_id: str = Query(..., description="Provider's auth_id (UUID)"),
    limit: int = Query(50, ge=1, le=100)
):
    """
    Get provider's withdrawal requests history.
    Returns requests ordered by created_at desc.
    """
    try:
        if not check_table_exists("withdrawal_requests"):
            return []
        
        response = supabase.table("withdrawal_requests").select("*").eq(
            "provider_auth_id", auth_id
        ).order("created_at", desc=True).limit(limit).execute()
        
        return response.data or []
        
    except Exception as e:
        logging.error(f"Failed to fetch withdrawal requests: {str(e)}")
        return []


@api_router.get("/admin/withdrawals")
def admin_list_withdrawals(
    x_admin_key: str = Header(None, alias="X-ADMIN-KEY"),
    status_filter: Optional[str] = Query(None, alias="status", description="Filter by status: pending, approved, rejected"),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0)
):
    """
    Admin endpoint to list all withdrawal requests.
    Protected by X-ADMIN-KEY header.
    """
    try:
        # 1. Security: Check admin key
        admin_key = os.environ.get("ADMIN_DASH_KEY")
        if not admin_key:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Admin service not configured. ADMIN_DASH_KEY is missing."
            )
        
        if not x_admin_key or x_admin_key != admin_key:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid or missing admin key"
            )
        
        # 2. Check table exists
        if not check_table_exists("withdrawal_requests"):
            return {"withdrawals": [], "total": 0}
        
        # 3. Build query
        query = supabase.table("withdrawal_requests").select("*", count="exact")
        
        # Apply status filter if provided
        if status_filter and status_filter in ["pending", "approved", "rejected"]:
            query = query.eq("status", status_filter)
        
        # Order and paginate
        response = query.order("created_at", desc=True).range(offset, offset + limit - 1).execute()
        
        return {
            "withdrawals": response.data or [],
            "total": response.count or len(response.data or []),
            "limit": limit,
            "offset": offset
        }
        
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Admin list withdrawals failed: {str(e)}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to fetch withdrawals: {str(e)}"
        )


@api_router.put("/admin/withdrawals/{withdrawal_id}")
async def admin_process_withdrawal(
    withdrawal_id: int,
    action_data: AdminWithdrawalAction,
    x_admin_key: str = Header(None, alias="X-ADMIN-KEY")
):
    """
    Admin endpoint to approve or reject withdrawal requests.
    Protected by X-ADMIN-KEY header.
    
    - approve: Deducts from provider wallet and marks as approved
    - reject: Marks as rejected (no balance change)
    """
    try:
        # 1. Security: Check admin key
        admin_key = os.environ.get("ADMIN_DASH_KEY")
        if not admin_key:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Admin service not configured. ADMIN_DASH_KEY is missing."
            )
        
        if not x_admin_key or x_admin_key != admin_key:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid or missing admin key"
            )
        
        # 2. Get withdrawal request
        if not check_table_exists("withdrawal_requests"):
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Withdrawal service not available"
            )
        
        withdrawal_response = supabase.table("withdrawal_requests").select("*").eq(
            "id", withdrawal_id
        ).execute()
        
        if not withdrawal_response.data:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Withdrawal request not found"
            )
        
        withdrawal = withdrawal_response.data[0]
        
        # 3. Validate status is pending
        if withdrawal.get("status") != "pending":
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Withdrawal request is already {withdrawal.get('status')}. Cannot process again."
            )
        
        provider_auth_id = withdrawal.get("provider_auth_id")
        amount = float(withdrawal.get("amount", 0))
        
        if action_data.action == "approve":
            # 4a. APPROVE: Deduct from provider wallet
            
            # Get provider wallet
            wallet_response = supabase.table("wallets").select("*").eq(
                "user_auth_id", provider_auth_id
            ).execute()
            
            if not wallet_response.data:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail="Provider wallet not found"
                )
            
            wallet = wallet_response.data[0]
            # Read from canonical `balance` column FIRST. All escrow-release and
            # wallet-update paths in this codebase write to `balance` (see line ~1311,
            # ~2221). `available_balance` is a sparsely-populated legacy mirror column
            # that may be stale. Reading it first caused a wrong starting balance
            # (e.g. stale 4000 → withdraw 2000 → result 2000 instead of 32000).
            balance_val = wallet.get("balance")
            if balance_val is None:
                balance_val = wallet.get("available_balance")
            available_balance = float(balance_val or 0)
            
            # Re-check balance
            if available_balance < amount:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Insufficient balance. Available: {available_balance}, Requested: {amount}"
                )
            
            # Deduct from wallet
            new_balance = available_balance - amount
            
            # Update wallet - handle both column names
            update_data = {"available_balance": new_balance}
            if wallet.get("balance") is not None:
                # Also update legacy balance column for consistency
                update_data["balance"] = new_balance
            
            supabase.table("wallets").update(update_data).eq("id", wallet["id"]).execute()
            
            # Update withdrawal request status
            supabase.table("withdrawal_requests").update({
                "status": "approved",
                "note": action_data.note or withdrawal.get("note"),
                "updated_at": datetime.utcnow().isoformat()
            }).eq("id", withdrawal_id).execute()
            
            # Log transaction
            withdrawal_paid_ref = f"withdraw_paid_{uuid.uuid4().hex[:12]}"
            if check_table_exists("wallet_transactions"):
                supabase.table("wallet_transactions").insert({
                    "user_auth_id": provider_auth_id,
                    "auth_id": provider_auth_id,
                    "type": "debit",
                    "direction": "debit",
                    "amount": amount,
                    "reference": withdrawal_paid_ref,
                    "description": f"Withdrawal approved - {CURRENCY}{amount:,.2f} paid",
                    "status": "completed",
                    "created_at": datetime.utcnow().isoformat(),
                    "metadata": {
                        "withdrawal_request_id": withdrawal_id,
                        "bank_name": withdrawal.get("bank_name"),
                        "account_number_last4": withdrawal.get("account_number", "")[-4:]
                    }
                }).execute()
            
            logging.info(f"Withdrawal {withdrawal_id} APPROVED. Amount: {amount}, Provider: {provider_auth_id}")
            
            # Create notification for provider about approval
            await create_notification(
                recipient_auth_id=provider_auth_id,
                notification_type="withdrawal_approved",
                title="Withdrawal Approved",
                message=f"Your withdrawal request for {CURRENCY}{amount:,.2f} has been approved. The funds will be transferred to your bank account shortly.",
                metadata={
                    "withdrawal_id": withdrawal_id,
                    "amount": amount
                }
            )
            
            return {
                "ok": True,
                "status": "approved",
                "message": f"Withdrawal approved. {CURRENCY}{amount:,.2f} deducted from provider wallet.",
                "withdrawal_id": withdrawal_id
            }
            
        elif action_data.action == "reject":
            # 4b. REJECT: Just update status (no balance change)
            
            supabase.table("withdrawal_requests").update({
                "status": "rejected",
                "note": action_data.note or withdrawal.get("note"),
                "updated_at": datetime.utcnow().isoformat()
            }).eq("id", withdrawal_id).execute()
            
            # Log transaction as failed
            if check_table_exists("wallet_transactions"):
                supabase.table("wallet_transactions").insert({
                    "user_auth_id": provider_auth_id,
                    "auth_id": provider_auth_id,
                    "type": "debit",
                    "direction": "debit",
                    "amount": amount,
                    "reference": f"withdraw_rejected_{withdrawal_id}",
                    "description": f"Withdrawal rejected - {action_data.note or 'No reason provided'}",
                    "status": "failed",
                    "created_at": datetime.utcnow().isoformat(),
                    "metadata": {
                        "withdrawal_request_id": withdrawal_id,
                        "admin_note": action_data.note
                    }
                }).execute()
            
            logging.info(f"Withdrawal {withdrawal_id} REJECTED. Amount: {amount}, Provider: {provider_auth_id}")
            
            # Create notification for provider about rejection
            await create_notification(
                recipient_auth_id=provider_auth_id,
                notification_type="withdrawal_rejected",
                title="Withdrawal Rejected",
                message=f"Your withdrawal request for {CURRENCY}{amount:,.2f} has been rejected. Reason: {action_data.note or 'No reason provided'}",
                metadata={
                    "withdrawal_id": withdrawal_id,
                    "amount": amount,
                    "reason": action_data.note
                }
            )
            
            return {
                "ok": True,
                "status": "rejected",
                "message": "Withdrawal request rejected.",
                "withdrawal_id": withdrawal_id
            }
        
        else:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid action. Use 'approve' or 'reject'."
            )
        
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Admin withdrawal processing failed: {str(e)}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to process withdrawal: {str(e)}"
        )


# ==================== PROVIDER DASHBOARD METRICS ENDPOINT ====================

@api_router.get("/providers/dashboard-metrics")
def get_provider_dashboard_metrics(
    auth_id: str = Query(..., description="Provider's auth_id (UUID)")
):
    """
    Lightweight endpoint for provider dashboard metrics.
    Returns wallet balances, earnings summaries, pending withdrawals, and recent transactions.
    Optimized for speed with minimal queries.
    """
    try:
        result = {
            "available_balance": 0,
            "escrow_balance": 0,
            "total_balance": 0,
            "total_earnings": 0,
            "pending_withdrawals_total": 0,
            "last_7_days_earnings": 0,
            "last_30_days_earnings": 0,
            "recent_transactions": []
        }
        
        # 1. Get wallet balances
        try:
            wallet_response = supabase.table("wallets").select(
                "available_balance, escrow_balance, balance"
            ).eq("user_auth_id", auth_id).execute()
            
            if wallet_response.data:
                w = wallet_response.data[0]
                # Read with fallback: 'balance' is the canonical column written
                # by all wallet update paths; 'available_balance' is an optional
                # mirror column some schemas have. Same pattern as
                # /api/wallet/me/computed (see line ~2313).
                # `balance` is what every payment, escrow and withdrawal path writes; `available_balance` can be
                # a stale mirror. Read it the same way as /wallet/me so the dashboard and wallet always agree.
                avail_raw = w.get("balance")
                if avail_raw is None:
                    avail_raw = w.get("available_balance")
                result["available_balance"] = float(avail_raw or 0)
                result["escrow_balance"] = float(w.get("escrow_balance") or 0)
                # total_balance = available + escrow
                result["total_balance"] = result["available_balance"] + result["escrow_balance"]
        except Exception as e:
            logging.warning(f"Failed to fetch wallet for {auth_id}: {e}")
        
        # 2. Get pending withdrawals total
        if check_table_exists("withdrawal_requests"):
            try:
                withdrawals_response = supabase.table("withdrawal_requests").select(
                    "amount"
                ).eq("provider_auth_id", auth_id).eq("status", "pending").execute()
                
                if withdrawals_response.data:
                    result["pending_withdrawals_total"] = sum(
                        float(w.get("amount") or 0) for w in withdrawals_response.data
                    )
            except Exception as e:
                logging.warning(f"Failed to fetch pending withdrawals for {auth_id}: {e}")
        
        # 3. Get transactions and calculate earnings
        _repair_missing_earnings_rows(auth_id)
        if check_table_exists("wallet_transactions"):
            try:
                # Fetch ALL transactions for this provider (we filter in Python).
                # Try auth_id first; fall back to user_auth_id if empty.
                all_tx_rows = []
                try:
                    tx_response = supabase.table("wallet_transactions").select(
                        "id, type, direction, amount, status, description, reference, booking_id, metadata, created_at"
                    ).eq("auth_id", auth_id).order("created_at", desc=True).execute()
                    all_tx_rows = tx_response.data or []
                except Exception:
                    pass

                # Older rows were written with user_auth_id instead of auth_id:
                # merge both so earnings and balances are never under-counted.
                try:
                    tx_response = supabase.table("wallet_transactions").select(
                        "id, type, direction, amount, status, description, reference, booking_id, metadata, created_at"
                    ).eq("user_auth_id", auth_id).order("created_at", desc=True).execute()
                    seen_ids = {r.get("id") for r in all_tx_rows}
                    all_tx_rows = all_tx_rows + [r for r in (tx_response.data or []) if r.get("id") not in seen_ids]
                    all_tx_rows.sort(key=lambda r: r.get("created_at") or "", reverse=True)
                except Exception:
                    pass

                # Recent transactions: top 10, normalized for UI
                result["recent_transactions"] = [
                    normalize_transaction(r) for r in all_tx_rows[:10]
                ]

                # ========================================================
                # EARNINGS = SUM(ESCROW_RELEASE credit, status=completed)
                # This is the single source of truth for provider earnings.
                # Prevents double counting from TOPUPs, refunds, adjustments.
                # ========================================================
                now = datetime.utcnow()
                seven_days_ago = now - timedelta(days=7)
                thirty_days_ago = now - timedelta(days=30)

                total = 0.0
                last_7 = 0.0
                last_30 = 0.0
                other_credits = 0.0

                for tx in all_tx_rows:
                    # Credits that are NOT earnings (top-ups, refunds, adjustments)
                    # are tracked so the dashboard can explain the balance.
                    try:
                        if (
                            (tx.get("status") or "completed").lower() == "completed"
                            and (tx.get("direction") or "").lower() == "credit"
                            and categorize_transaction(tx) in (CATEGORY_TOPUP, CATEGORY_REFUND, "ADJUSTMENT")
                        ):
                            other_credits += float(tx.get("amount") or 0)
                    except (TypeError, ValueError):
                        pass
                    # Only count completed escrow release credits
                    if (tx.get("status") or "completed").lower() != "completed":
                        continue
                    if (tx.get("direction") or "").lower() != "credit":
                        continue
                    if categorize_transaction(tx) != CATEGORY_ESCROW_RELEASE:
                        continue

                    try:
                        amount = float(tx.get("amount") or 0)
                    except (TypeError, ValueError):
                        continue
                    if amount <= 0:
                        continue

                    total += amount

                    created_str = tx.get("created_at")
                    if created_str:
                        try:
                            created_at = datetime.fromisoformat(created_str.replace("Z", "+00:00"))
                            created_at = created_at.replace(tzinfo=None)
                            if created_at >= seven_days_ago:
                                last_7 += amount
                            if created_at >= thirty_days_ago:
                                last_30 += amount
                        except Exception as parse_err:
                            logging.debug(f"Date parse error: {parse_err}")
                            # If we can't parse the date, fall back to including it in 30d window
                            last_30 += amount

                result["total_earnings"] = round(total, 2)
                result["last_7_days_earnings"] = round(last_7, 2)
                result["last_30_days_earnings"] = round(last_30, 2)
                result["other_credits_total"] = round(other_credits, 2)

            except Exception as e:
                logging.warning(f"Failed to fetch transactions for {auth_id}: {e}")
        
        return result
        
    except Exception as e:
        logging.error(f"Provider dashboard metrics failed for {auth_id}: {str(e)}")
        # Return empty metrics instead of 500 error
        return {
            "available_balance": 0,
            "escrow_balance": 0,
            "total_balance": 0,
            "total_earnings": 0,
            "pending_withdrawals_total": 0,
            "last_7_days_earnings": 0,
            "last_30_days_earnings": 0,
            "recent_transactions": []
        }


# ==================== NOTIFICATIONS SYSTEM (Phase 2B) ====================

async def create_notification(
    recipient_auth_id: str,
    notification_type: str,
    title: str,
    message: str,
    actor_auth_id: Optional[str] = None,
    metadata: Optional[dict] = None
) -> bool:
    """
    Create a notification for a user.
    Returns True if successful, False otherwise.
    Fails gracefully without raising exceptions.
    Uses auth_id column (uuid) for recipient identification.

    Persists optional `actor_auth_id` and `metadata` (JSONB) when columns exist.
    """
    try:
        if not recipient_auth_id:
            logging.warning("Cannot create notification: recipient_auth_id is None")
            return False
        
        if not check_table_exists("notifications"):
            logging.warning("Notifications table does not exist")
            return False
        
        # Fire-and-forget device push (best effort) alongside the in-app row.
        try:
            import asyncio as _aio
            from push_and_public import send_push_sync as _push
            _aio.get_event_loop().run_in_executor(
                None, _push, recipient_auth_id, title, message,
                {"type": notification_type, **(metadata or {})})
        except Exception as _pe:
            logging.warning("[push] schedule failed: %s", _pe)

        # Build notification data - full payload first
        notification_data = {
            "auth_id": recipient_auth_id,
            "type": notification_type,
            "title": title,
            "message": message,
            "read": False,
            # Explicit UTC-aware ISO timestamp (with +00:00 suffix) so the
            # frontend's `new Date(...)` parses unambiguously. Without this,
            # Postgres' DEFAULT NOW() returned a naive string that JS
            # interpreted as LOCAL time, producing "1h ago" for new notifications
            # in WAT (UTC+1) browsers.
            "created_at": datetime.now(timezone.utc).isoformat(),
        }
        if actor_auth_id:
            notification_data["actor_auth_id"] = actor_auth_id
        if metadata is not None:
            # metadata column should be JSONB; supabase client serializes dict
            notification_data["metadata"] = metadata

        try:
            result = supabase.table("notifications").insert(notification_data).execute()
            if result.data:
                logging.info(
                    f"Notification created: type={notification_type}, "
                    f"recipient={recipient_auth_id[:8]}..., has_meta={metadata is not None}"
                )
                return True
        except Exception as insert_error:
            logging.warning(f"Notification insert with full payload failed: {insert_error}")

            # Progressive fallback 1: drop metadata if column missing
            try:
                fb1 = dict(notification_data)
                fb1.pop("metadata", None)
                result = supabase.table("notifications").insert(fb1).execute()
                if result.data:
                    logging.info(f"Notification created (no metadata): type={notification_type}")
                    return True
            except Exception as e1:
                logging.warning(f"Fallback (no metadata) failed: {e1}")

            # Progressive fallback 2: drop actor_auth_id
            try:
                fb2 = dict(notification_data)
                fb2.pop("metadata", None)
                fb2.pop("actor_auth_id", None)
                result = supabase.table("notifications").insert(fb2).execute()
                if result.data:
                    logging.info(f"Notification created (no actor/meta): type={notification_type}")
                    return True
            except Exception as e2:
                logging.warning(f"Fallback (no actor/meta) failed: {e2}")

            # Progressive fallback 3: drop title (older schema)
            try:
                fb3 = {
                    "auth_id": recipient_auth_id,
                    "type": notification_type,
                    "message": f"{title}: {message}",
                    "read": False,
                }
                result = supabase.table("notifications").insert(fb3).execute()
                if result.data:
                    logging.info(f"Notification created (minimal): type={notification_type}")
                    return True
            except Exception as e3:
                logging.warning(f"Minimal fallback failed: {e3}")
        
        return False
        
    except Exception as e:
        logging.error(f"Failed to create notification: {str(e)}")
        return False


@api_router.get("/notifications/me")
def get_my_notifications(
    auth_id: str = Query(..., description="User's auth_id (UUID)"),
    unread_only: bool = Query(False, description="Filter to unread only"),
    limit: int = Query(50, ge=1, le=100),
    offset: int = Query(0, ge=0)
):
    """
    Get notifications for a user, ordered newest first.
    Uses auth_id (uuid) column to filter.
    """
    try:
        if not check_table_exists("notifications"):
            logging.warning("Notifications table does not exist")
            return []
        
        # Debug logging
        logging.info(f"Fetching notifications for auth_id={auth_id}, unread_only={unread_only}, limit={limit}, offset={offset}")
        
        # Query using auth_id column (the actual column name in DB)
        query = supabase.table("notifications").select("*").eq("auth_id", auth_id)
        
        if unread_only:
            query = query.eq("read", False)
        
        response = query.order("created_at", desc=True).range(
            offset, offset + limit - 1
        ).execute()
        
        result = response.data or []
        
        # Debug: log count for this auth_id
        if not result:
            try:
                count_resp = supabase.table("notifications").select("id", count="exact").eq("auth_id", auth_id).execute()
                logging.info(f"Notifications for auth_id={auth_id}: found {count_resp.count} total in DB but returned {len(result)}")
            except Exception as count_err:
                logging.warning(f"Count check failed: {count_err}")
        else:
            logging.info(f"Returning {len(result)} notifications for auth_id={auth_id}")
        
        return result
        
    except Exception as e:
        logging.error(f"Failed to fetch notifications for auth_id={auth_id}: {str(e)}")
        return []


@api_router.get("/notifications/unread-count")
def get_unread_count(
    auth_id: str = Query(..., description="User's auth_id (UUID)")
):
    """
    Get count of unread notifications for a user.
    """
    try:
        if not check_table_exists("notifications"):
            return {"count": 0, "unread": 0}
        
        response = supabase.table("notifications").select(
            "id", count="exact"
        ).eq("auth_id", auth_id).eq("read", False).execute()
        
        count = response.count or 0
        logging.info(f"Unread count for auth_id={auth_id}: {count}")
        
        return {"count": count, "unread": count}
        
    except Exception as e:
        logging.error(f"Failed to get unread count for auth_id={auth_id}: {str(e)}")
        return {"count": 0, "unread": 0}


class MarkReadRequest(BaseModel):
    auth_id: str
    ids: Optional[List[int]] = None
    notification_ids: Optional[List[int]] = None  # Alternative field name
    mark_all: bool = False


@api_router.post("/notifications/mark-read")
def mark_notifications_read(request: MarkReadRequest):
    """
    Mark notifications as read.
    Either provide specific IDs or set mark_all=true.
    """
    try:
        if not check_table_exists("notifications"):
            return {"success": False, "message": "Notifications not available"}
        
        now = datetime.utcnow().isoformat()
        
        # Support both 'ids' and 'notification_ids' field names
        notification_ids = request.ids or request.notification_ids or []
        
        if request.mark_all:
            # Mark all unread notifications as read
            try:
                supabase.table("notifications").update({
                    "read": True
                }).eq("auth_id", request.auth_id).eq("read", False).execute()
            except Exception as e:
                logging.warning(f"Mark all read failed: {e}")
            
            return {"success": True, "message": "All notifications marked as read"}
        
        elif notification_ids and len(notification_ids) > 0:
            # Mark specific notifications as read
            for notification_id in notification_ids:
                try:
                    supabase.table("notifications").update({
                        "read": True
                    }).eq("id", notification_id).eq("auth_id", request.auth_id).execute()
                except Exception as e:
                    logging.warning(f"Failed to mark notification {notification_id} as read: {e}")
            
            return {"success": True, "message": f"Marked {len(notification_ids)} notifications as read"}
        
        else:
            return {"success": False, "message": "Provide either 'ids', 'notification_ids', or 'mark_all'"}
        
    except Exception as e:
        logging.error(f"Failed to mark notifications as read: {str(e)}")
        return {"success": False, "message": str(e)}


@api_router.post("/notifications/register-token", status_code=status.HTTP_201_CREATED)
def register_notification_token(request: NotificationTokenCreate):
    """Register or refresh a mobile push token for a Supabase auth UUID."""
    user = supabase.table("users").select("auth_id").eq("auth_id", request.auth_id).limit(1).execute()
    if not user.data:
        raise HTTPException(status_code=404, detail="User not found")
    if not check_table_exists("notification_tokens"):
        raise HTTPException(status_code=503, detail="Notification token service not provisioned")

    data = {
        "auth_id": request.auth_id,
        "token": request.token,
        "platform": request.platform,
        "device_id": request.device_id,
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }
    try:
        existing = supabase.table("notification_tokens").select("id").eq(
            "auth_id", request.auth_id
        ).eq("token", request.token).limit(1).execute()
        if existing.data:
            result = supabase.table("notification_tokens").update(data).eq("id", existing.data[0]["id"]).execute()
        else:
            result = supabase.table("notification_tokens").insert(data).execute()
        return {"ok": True, "token": result.data[0] if result.data else data}
    except Exception as e:
        logging.error(f"[notifications/register-token] failed: {e}")
        raise HTTPException(status_code=500, detail="Failed to register notification token")


# ==================== BOOKING CHAT ENDPOINTS (Phase 2C) ====================

def get_booking_provider_uuid(booking: dict) -> Optional[str]:
    """Get provider UUID from booking, handling both provider_id and stylist_auth_id fields."""
    return booking.get("provider_id") or booking.get("stylist_auth_id")


def is_chat_participant(booking: dict, auth_id: str) -> bool:
    """Check if auth_id is a participant in the booking chat."""
    customer_auth_id = booking.get("customer_auth_id")
    provider_uuid = get_booking_provider_uuid(booking)
    return auth_id == customer_auth_id or auth_id == provider_uuid


@api_router.get("/bookings/{booking_id}/chat")
def get_booking_chat(
    booking_id: int,
    auth_id: str = Query(..., description="User's auth_id (UUID)"),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0)
):
    """
    Get chat messages for a booking.
    Only participants (customer or provider) can access.
    """
    try:
        # 1. Get booking
        booking_response = supabase.table("bookings").select(
            "id, customer_auth_id, provider_id, stylist_auth_id, status"
        ).eq("id", booking_id).execute()
        
        if not booking_response.data:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Booking not found"
            )
        
        booking = booking_response.data[0]
        
        # 2. Validate participant
        if not is_chat_participant(booking, auth_id):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You are not a participant in this booking"
            )
        
        # 3. Get provider UUID
        provider_uuid = get_booking_provider_uuid(booking)
        customer_auth_id = booking.get("customer_auth_id")
        
        # 4. Fetch chat messages (ordered ASC for chronological display)
        if not check_table_exists("chats"):
            return {
                "messages": [],
                "participants": {
                    "customer_auth_id": customer_auth_id,
                    "provider_auth_id": provider_uuid
                }
            }
        
        chat_response = supabase.table("chats").select("*").eq(
            "booking_id", booking_id
        ).order("created_at", desc=False).range(offset, offset + limit - 1).execute()
        
        return {
            "messages": chat_response.data or [],
            "participants": {
                "customer_auth_id": customer_auth_id,
                "provider_auth_id": provider_uuid
            }
        }
        
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Failed to get booking chat: {str(e)}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to load chat: {str(e)}"
        )


class SendChatMessageRequest(BaseModel):
    auth_id: str
    message: str = Field(..., min_length=1, max_length=2000)


@api_router.post("/bookings/{booking_id}/chat")
async def send_chat_message(
    booking_id: int,
    request: SendChatMessageRequest
):
    """
    Send a chat message for a booking.
    Only participants (customer or provider) can send.
    """
    try:
        # 1. Get booking
        booking_response = supabase.table("bookings").select(
            "id, customer_auth_id, provider_id, stylist_auth_id, status"
        ).eq("id", booking_id).execute()
        
        if not booking_response.data:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Booking not found"
            )
        
        booking = booking_response.data[0]
        
        # 2. Validate participant
        if not is_chat_participant(booking, request.auth_id):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You are not a participant in this booking"
            )
        
        # 3. Determine sender and receiver
        customer_auth_id = booking.get("customer_auth_id")
        provider_uuid = get_booking_provider_uuid(booking)
        
        sender_auth_id = request.auth_id
        receiver_auth_id = provider_uuid if request.auth_id == customer_auth_id else customer_auth_id
        _assert_not_blocked(request.auth_id, receiver_auth_id)
        
        # 4. Insert chat message
        if not check_table_exists("chats"):
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Chat service not available"
            )
        
        chat_data = {
            "booking_id": booking_id,
            "sender_auth_id": sender_auth_id,
            "receiver_auth_id": receiver_auth_id,
            "message": request.message.strip(),
            "read": False
        }
        
        result = supabase.table("chats").insert(chat_data).execute()
        
        if not result.data:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Failed to send message"
            )
        
        inserted_message = result.data[0]
        
        # 5. Create notification for receiver (graceful - don't fail if notifications unavailable)
        try:
            # Get sender name
            sender_name = "Someone"
            sender_response = supabase.table("users").select("name").eq("auth_id", sender_auth_id).execute()
            if sender_response.data:
                sender_name = sender_response.data[0].get("name") or "Someone"
            
            await create_notification(
                recipient_auth_id=receiver_auth_id,
                notification_type="chat_message",
                title="New Message",
                message=f"{sender_name} sent you a message about your booking",
                actor_auth_id=sender_auth_id,
                metadata={"booking_id": booking_id, "chat_id": inserted_message["id"]}
            )
        except Exception as notif_error:
            logging.warning(f"Failed to create chat notification: {notif_error}")
        
        logging.info(f"Chat message sent: booking={booking_id}, sender={sender_auth_id[:8]}...")
        
        return inserted_message
        
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Failed to send chat message: {str(e)}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to send message: {str(e)}"
        )


class MarkChatReadRequest(BaseModel):
    auth_id: str


@api_router.post("/bookings/{booking_id}/chat/mark-read")
def mark_chat_read(
    booking_id: int,
    request: MarkChatReadRequest
):
    """
    Mark all chat messages as read for a participant.
    Only marks messages where receiver_auth_id matches the auth_id.
    """
    try:
        # 1. Get booking
        booking_response = supabase.table("bookings").select(
            "id, customer_auth_id, provider_id, stylist_auth_id"
        ).eq("id", booking_id).execute()
        
        if not booking_response.data:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Booking not found"
            )
        
        booking = booking_response.data[0]
        
        # 2. Validate participant
        if not is_chat_participant(booking, request.auth_id):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You are not a participant in this booking"
            )
        
        # 3. Mark messages as read
        if not check_table_exists("chats"):
            return {"success": True, "updated_count": 0}
        
        now = datetime.utcnow().isoformat()
        
        # Get count of unread messages first
        count_response = supabase.table("chats").select("id", count="exact").eq(
            "booking_id", booking_id
        ).eq("receiver_auth_id", request.auth_id).eq("read", False).execute()
        
        unread_count = count_response.count or 0
        
        if unread_count > 0:
            # Update to read
            try:
                supabase.table("chats").update({
                    "read": True,
                    "read_at": now
                }).eq("booking_id", booking_id).eq(
                    "receiver_auth_id", request.auth_id
                ).eq("read", False).execute()
            except Exception:
                # Try without read_at if column doesn't exist
                supabase.table("chats").update({
                    "read": True
                }).eq("booking_id", booking_id).eq(
                    "receiver_auth_id", request.auth_id
                ).eq("read", False).execute()
        
        return {"success": True, "updated_count": unread_count}
        
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Failed to mark chat as read: {str(e)}")
        return {"success": False, "updated_count": 0, "error": str(e)}


@api_router.get("/chat/unread-count")
def get_chat_unread_count(
    auth_id: str = Query(..., description="User's auth_id (UUID)")
):
    """
    Get total unread chat message count across all bookings.
    """
    try:
        if not check_table_exists("chats"):
            return {"unread_count": 0}
        
        # Count only what the Messages screen can show: unread messages sent TO this user by
        # someone else, inside bookings that are still live (the list hides cancelled/declined
        # ones, which used to leave a badge of 1 with nothing to open).
        rows = supabase.table("chats").select("id, booking_id, sender_auth_id").eq(
            "receiver_auth_id", auth_id
        ).eq("read", False).limit(2000).execute().data or []
        rows = [r for r in rows if r.get("sender_auth_id") != auth_id]
        if not rows:
            return {"unread_count": 0}
        ids = list({r["booking_id"] for r in rows if r.get("booking_id") is not None})
        live = set()
        if ids:
            for b in supabase.table("bookings").select("id, status").in_("id", ids).execute().data or []:
                if b.get("status") not in ("canceled", "declined"):
                    live.add(b["id"])
        return {"unread_count": sum(1 for r in rows if r.get("booking_id") in live)}
        
    except Exception as e:
        logging.error(f"Failed to get chat unread count: {str(e)}")
        return {"unread_count": 0}


# ==================== PROVIDER SERVICES ENDPOINTS ====================
# Using the existing 'services' table in Supabase with enhanced schema
# Table mapping: stylist_id -> provider_id, category -> sub_service_id (composite), name -> sub_service_name

def parse_category_field(category_str):
    """Parse the category field which stores: category_id|service_id|sub_service_id"""
    if not category_str:
        return {"category_id": "", "service_id": "", "sub_service_id": ""}
    parts = category_str.split("|")
    return {
        "category_id": parts[0] if len(parts) > 0 else "",
        "service_id": parts[1] if len(parts) > 1 else "",
        "sub_service_id": parts[2] if len(parts) > 2 else parts[0]
    }

def build_category_field(category_id, service_id, sub_service_id):
    """Build the composite category field"""
    return f"{category_id}|{service_id}|{sub_service_id}"

def parse_service_record(item):
    """Parse a services table record into ProviderServiceResponse format"""
    parsed = parse_category_field(item.get("category"))
    name_parts = (item.get("name") or "").split("||")
    sub_service_name = name_parts[0].replace(" (disabled)", "")
    description = name_parts[1] if len(name_parts) > 1 else None
    
    # Parse service modes from name suffix
    in_store = True
    home_service = False
    travel_service = False
    if "||modes:" in (item.get("name") or ""):
        modes_part = item.get("name").split("||modes:")[-1].split("||")[0] if "||modes:" in item.get("name") else ""
        in_store = "in_store" in modes_part
        home_service = "home" in modes_part
        travel_service = "travel" in modes_part
    
    return {
        "id": item["id"],
        "provider_id": item.get("stylist_id") or 0,
        "sub_service_id": parsed["sub_service_id"],
        "sub_service_name": sub_service_name,
        "service_id": parsed["service_id"],
        "category_id": parsed["category_id"],
        "price": float(item.get("price") or 0),
        "duration_minutes": item.get("duration") or 60,
        "description": description,
        "in_store": in_store,
        "home_service": home_service,
        "travel_service": travel_service,
        "is_active": "(disabled)" not in (item.get("name") or "")
    }


def parse_product_record(item):
    """Parse a products table record into a normalized product dict."""
    # image_urls may be stored as JSON string or array
    imgs = item.get("image_urls") or item.get("image_url") or []
    if isinstance(imgs, str):
        try:
            imgs = json.loads(imgs)
        except Exception:
            # fallback: comma-separated
            imgs = [s.strip() for s in imgs.split(",") if s.strip()]
    # seller may be referenced by seller_id or provider_id
    seller_id = item.get("seller_id") or item.get("provider_id") or item.get("user_id")
    approved = bool(item.get("approved") if item.get("approved") is not None else False)
    return {
        "id": item.get("id"),
        "name": item.get("name") or item.get("title") or "",
        "description": item.get("description") or None,
        "price": float(item.get("price") or 0),
        "stock": int(item.get("stock") or item.get("quantity") or 0),
        "image_urls": imgs or [],
        "is_active": approved,
        "approved": approved,
        "seller_id": seller_id,
        "seller_auth_id": item.get("seller_auth_id") or item.get("provider_auth_id") or None,
        "raw": item,
    }

def parse_shop_review(item):
    """Parse a shop review row into a normalized review dict."""
    return {
        "id": item.get("id"),
        "product_id": item.get("product_id"),
        "reviewer_auth_id": item.get("reviewer_auth_id"),
        "rating": int(item.get("rating") or 0),
        "comment": item.get("comment"),
        "created_at": item.get("created_at"),
        "updated_at": item.get("updated_at"),
    }


def parse_shop_order(item, items=None):
    """Parse a shop order row into a normalized order dict."""
    order = {
        "id": item.get("id"),
        "customer_auth_id": item.get("customer_auth_id"),
        "status": item.get("status"),
        "total_amount": float(item.get("total_amount") or 0),
        "shipping_address": item.get("shipping_address"),
        "note": item.get("note"),
        "payment_reference": item.get("payment_reference"),
        "created_at": item.get("created_at"),
        "updated_at": item.get("updated_at"),
        "refund_reason": item.get("refund_reason"),
        "refund_requested_at": item.get("refund_requested_at"),
        "refund_decline_reason": item.get("refund_decline_reason"),
        "refund_declined_at": item.get("refund_declined_at"),
        "refund_evidence_urls": item.get("refund_evidence_urls") or [],
        "refund_transfer_ref": item.get("refund_transfer_ref"),
        "refunded_at": item.get("refunded_at"),
        "refund_escalated_at": item.get("refund_escalated_at"),
    }
    if items is not None:
        order["items"] = items
    return order

def _require_products_table():
    if not check_table_exists("products"):
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Products table not provisioned.")


def _require_shop_order_tables():
    if not check_table_exists("shop_orders") or not check_table_exists("shop_order_items"):
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Shop order service not provisioned. Apply migration phase23_shop.sql.")


def _require_shop_review_table():
    if not check_table_exists("shop_reviews"):
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Shop review service not provisioned. Apply migration phase23_shop.sql.")


def _load_shop_order(order_id: int) -> dict:
    order_response = supabase.table("shop_orders").select("*").eq("id", order_id).limit(1).execute()
    if not order_response.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Shop order not found")
    order = order_response.data[0]
    items_response = supabase.table("shop_order_items").select("*").eq("order_id", order_id).execute()
    order_items = items_response.data or []
    return parse_shop_order(order, items=order_items)


def build_service_name(sub_service_name, description, in_store, home_service, travel_service, is_active):
    """Build the service name field with metadata"""
    name = sub_service_name if is_active else f"{sub_service_name} (disabled)"
    if description:
        name += f"||{description}"
    modes = []
    if in_store:
        modes.append("in_store")
    if home_service:
        modes.append("home")
    if travel_service:
        modes.append("travel")
    if modes:
        name += f"||modes:{','.join(modes)}"
    return name

@api_router.post("/provider-services", response_model=ProviderServiceResponse, status_code=status.HTTP_201_CREATED)
def create_provider_service(service_data: ProviderServiceCreate):
    """Create or update a provider service"""
    try:
        category_field = build_category_field(
            service_data.category_id, 
            service_data.service_id, 
            service_data.sub_service_id
        )
        
        # Check if service already exists
        existing = supabase.table("services").select("*").eq(
            "stylist_id", service_data.provider_id
        ).eq("category", category_field).execute()
        
        service_name = build_service_name(
            service_data.sub_service_name,
            service_data.description,
            service_data.in_store,
            service_data.home_service,
            service_data.travel_service,
            service_data.is_active
        )
        
        if existing.data:
            # Update existing
            update_data = {
                "name": service_name,
                "price": service_data.price,
                "duration": service_data.duration_minutes
            }
            response = supabase.table("services").update(update_data).eq("id", existing.data[0]["id"]).execute()
            return parse_service_record(response.data[0])
        
        # Create new
        service_dict = {
            "stylist_id": service_data.provider_id,
            "category": category_field,
            "name": service_name,
            "price": service_data.price,
            "duration": service_data.duration_minutes
        }
        
        response = supabase.table("services").insert(service_dict).execute()
        return parse_service_record(response.data[0])
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to create provider service: {str(e)}"
        )

@api_router.get("/provider-services/{provider_id}")
def get_provider_services(provider_id: int, active_only: bool = False):
    """Get all services for a provider"""
    try:
        response = supabase.table("services").select("*").eq("stylist_id", provider_id).execute()
        
        services = [parse_service_record(item) for item in response.data if not str(item.get("category") or "").startswith("custom|custom|")]
        
        if active_only:
            services = [s for s in services if s["is_active"]]
        
        return services
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to fetch provider services: {str(e)}"
        )

@api_router.put("/provider-services/{service_id}", response_model=ProviderServiceResponse)
async def update_provider_service(service_id: int, service_update: ProviderServiceUpdate):
    """Update a provider service"""
    try:
        existing = supabase.table("services").select("*").eq("id", service_id).execute()
        if not existing.data:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Provider service not found"
            )
        
        current = existing.data[0]
        current_parsed = parse_service_record(current)
        
        # Build updated values
        is_active = service_update.is_active if service_update.is_active is not None else current_parsed["is_active"]
        in_store = service_update.in_store if service_update.in_store is not None else current_parsed["in_store"]
        home_service = service_update.home_service if service_update.home_service is not None else current_parsed["home_service"]
        travel_service = service_update.travel_service if service_update.travel_service is not None else current_parsed["travel_service"]
        description = service_update.description if service_update.description is not None else current_parsed["description"]
        
        update_data = {}
        if service_update.price is not None:
            update_data["price"] = service_update.price
        if service_update.duration_minutes is not None:
            update_data["duration"] = service_update.duration_minutes
        
        # Always update name if any mode or status changed
        update_data["name"] = build_service_name(
            current_parsed["sub_service_name"],
            description,
            in_store,
            home_service,
            travel_service,
            is_active
        )
        
        response = supabase.table("services").update(update_data).eq("id", service_id).execute()
        return parse_service_record(response.data[0])
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to update provider service: {str(e)}"
        )

@api_router.patch("/provider-services/{service_id}", response_model=ProviderServiceResponse)
async def patch_provider_service(service_id: int, service_update: ProviderServiceUpdate):
    """Compatibility alias for mobile clients using PATCH for service updates."""
    return await update_provider_service(service_id, service_update)

@api_router.post("/provider-services/toggle/{provider_id}")
def toggle_provider_services(provider_id: int, request: BulkServiceToggleRequest):
    """Bulk toggle services for a provider - upsert behavior"""
    try:
        results = []
        for svc in request.services:
            category_field = build_category_field(svc.category_id, svc.service_id, svc.sub_service_id)
            
            # Check if service exists
            existing = supabase.table("services").select("*").eq(
                "stylist_id", provider_id
            ).eq("category", category_field).execute()
            
            service_name = build_service_name(
                svc.sub_service_name,
                svc.description,
                svc.in_store,
                svc.home_service,
                svc.travel_service,
                svc.is_active
            )
            
            if existing.data:
                # Update existing
                update_data = {
                    "name": service_name,
                    "price": svc.price,
                    "duration": svc.duration_minutes
                }
                response = supabase.table("services").update(update_data).eq("id", existing.data[0]["id"]).execute()
                results.append(parse_service_record(response.data[0]))
            else:
                # Create new only if is_active is True
                if svc.is_active:
                    service_dict = {
                        "stylist_id": provider_id,
                        "category": category_field,
                        "name": service_name,
                        "price": svc.price,
                        "duration": svc.duration_minutes
                    }
                    response = supabase.table("services").insert(service_dict).execute()
                    results.append(parse_service_record(response.data[0]))
        
        return {
            "message": f"Successfully updated {len(results)} services",
            "services": results
        }
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to toggle provider services: {str(e)}"
        )

@api_router.delete("/provider-services/{service_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_provider_service(service_id: int):
    """Delete a provider service"""
    try:
        existing = supabase.table("services").select("*").eq("id", service_id).execute()
        if not existing.data:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Provider service not found"
            )
        
        supabase.table("services").delete().eq("id", service_id).execute()
        return None
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to delete provider service: {str(e)}"
        )


# ==================== SERVICE CATALOG ENDPOINTS ====================

@api_router.get("/catalog/categories")
async def get_service_categories():
    """Get all service categories"""
    from service_catalog import get_all_categories
    return get_all_categories()

@api_router.get("/categories")
async def get_categories_compatibility():
    """Compatibility alias for the authoritative catalog categories route."""
    return await get_service_categories()

@api_router.get("/catalog/categories/{category_id}")
def get_category(category_id: str):
    """Get a specific category with its services"""
    from service_catalog import get_category
    category = get_category(category_id)
    if not category:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Category not found"
        )
    return category

@api_router.get("/catalog/services")
def get_all_services():
    """Get all services (parent-level)"""
    from service_catalog import get_all_services
    return get_all_services()

@api_router.get("/catalog/services/{service_id}")
def get_service(service_id: str):
    """Get a specific service with its sub-services"""
    from service_catalog import get_service
    service = get_service(service_id)
    if not service:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Service not found"
        )
    return service

@api_router.get("/catalog/sub-services")
def get_all_sub_services():
    """Get all sub-services (flat list)"""
    from service_catalog import get_all_sub_services
    return get_all_sub_services()

@api_router.get("/catalog/sub-services/{service_id}")
def get_sub_services_by_service(service_id: str):
    """Get all sub-services for a specific service"""
    from service_catalog import get_sub_services_by_service
    return get_sub_services_by_service(service_id)


# ==================== PROVIDER LISTING ENDPOINTS (Phase 1.4) ====================

def _log_search():
    try:
        supabase.table("search_events").insert({}).execute()
    except Exception:  # noqa: BLE001  (table not created yet: ignore)
        pass


# ---- tiny in-memory cache for public, slow-changing data (per server process) ----
_TTL_STORE: Dict[str, tuple] = {}
_TTL_LOCK = threading.Lock()


def _ttl_load_parallel(prefix: str, loaders: Dict[str, Any], ttl: float) -> Dict[str, Any]:
    """Return {name: value}. Fresh values come from the cache; stale/missing ones are loaded in parallel."""
    now = _clock.time()
    out: Dict[str, Any] = {}
    todo = []
    for name in loaders:
        hit = _TTL_STORE.get(f"{prefix}:{name}")
        if hit and now - hit[0] < ttl:
            out[name] = hit[1]
        else:
            todo.append(name)
    if todo:
        with ThreadPoolExecutor(max_workers=len(todo)) as pool:
            futures = {n: pool.submit(loaders[n]) for n in todo}
            for n, f in futures.items():
                try:
                    val = f.result()
                except Exception:
                    stale = _TTL_STORE.get(f"{prefix}:{n}")
                    if stale is None:
                        raise
                    val = stale[1]  # the database hiccuped: serve the last good copy
                with _TTL_LOCK:
                    _TTL_STORE[f"{prefix}:{n}"] = (_clock.time(), val)
                out[n] = val
    return out


@api_router.get("/providers/with-services")
def get_providers_with_services(
    background_tasks: BackgroundTasks,
    category_id: Optional[str] = None,
    service_id: Optional[str] = None,
    city: Optional[str] = None,
    min_price: Optional[float] = None,
    max_price: Optional[float] = None,
    lat: Optional[float] = None,
    lng: Optional[float] = None,
    area_id: Optional[int] = None,
    sort: Optional[str] = None,
    country: Optional[str] = None,
    include_new: bool = False,
    gender: Optional[str] = None,
):
    """Get providers who have at least one active service (include_new=true also returns providers who have
    not added a service yet, flagged by active_service_count 0, for the Recently joined row). With lat/lng each provider gets distance_km;
    sort=nearest orders by it; area_id limits to one area."""
    # Count real searches (a category, service, price or city filter), never who searched
    if (category_id or service_id or city or min_price or max_price):
        background_tasks.add_task(_log_search)
    try:
        # The five tables below are public marketplace data used by every home/search screen.
        # They are read in parallel and kept for a short time (PROVIDERS_CACHE_SECONDS, default 30)
        # instead of five sequential full-table queries on every request.
        def _load_stylists():
            # location columns need the phase34 migration
            for cols in (
                "*, users!stylists_user_id_fkey(name, email, latitude, longitude, area_id, city, country_code, gender, is_deleted)",
                "*, users!stylists_user_id_fkey(name, email, latitude, longitude, area_id, city, country_code, is_deleted)",
                "*, users!stylists_user_id_fkey(name, email)",
            ):
                try:
                    return supabase.table("stylists").select(cols).execute().data or []
                except Exception:
                    last = cols
            return supabase.table("stylists").select(last).execute().data or []

        def _load_staff_genders():
            out: Dict[str, set] = {}
            try:
                for st_row in supabase.table("staff").select("business_auth_id, gender, is_active").execute().data or []:
                    if st_row.get("gender") and st_row.get("is_active") is not False:
                        out.setdefault(st_row.get("business_auth_id"), set()).add(st_row["gender"])
            except Exception:
                pass
            return out

        def _load_areas():
            try:
                return {a["id"]: a for a in (supabase.table("service_areas").select("*").execute().data or [])}
            except Exception:
                return {}

        def _load_ratings():
            sums, cnts = {}, {}
            try:
                for r in supabase.table("reviews").select("provider_auth_id, rating").execute().data or []:
                    k = r.get("provider_auth_id")
                    if k and r.get("rating") is not None:
                        sums[k] = sums.get(k, 0) + float(r["rating"])
                        cnts[k] = cnts.get(k, 0) + 1
            except Exception:
                pass
            return sums, cnts

        def _load_services():
            by_stylist = {}
            for svc in supabase.table("services").select("*").execute().data or []:
                by_stylist.setdefault(svc.get("stylist_id"), []).append(svc)
            return by_stylist

        ttl = float(os.environ.get("PROVIDERS_CACHE_SECONDS", "30"))
        loaders = {
            "stylists": _load_stylists, "staff": _load_staff_genders, "areas": _load_areas,
            "ratings": _load_ratings, "services": _load_services,
        }
        loaded = _ttl_load_parallel("providers", loaders, ttl)
        want_gender = _clean_gender(gender)
        staff_genders_by_biz = loaded["staff"]
        area_by_id = loaded["areas"]
        rating_sum, rating_cnt = loaded["ratings"]
        services_by_stylist = loaded["services"]
        providers_with_services = []

        for stylist in (dict(r) for r in loaded["stylists"]):
            provider_id = stylist["user_id"]
            _u = stylist.get("users") or {}
            if (
                _u.get("is_deleted") is True
                or not _u  # stylist row whose user no longer exists
                or str(_u.get("name") or "").strip().lower() == "deleted user"
                or str(_u.get("email") or "").lower().endswith("@deleted.invalid")
            ):
                continue  # deleted accounts are not listed anywhere (also catches ones scrubbed but never flagged)
            
            active_services = []
            for svc in services_by_stylist.get(provider_id, []):
                parsed = parse_service_record(svc)
                if parsed["is_active"]:
                    # Apply filters
                    if category_id and parsed["category_id"] != category_id:
                        continue
                    if service_id and parsed["service_id"] != service_id:
                        continue
                    if min_price and parsed["price"] < min_price:
                        continue
                    if max_price and parsed["price"] > max_price:
                        continue
                    active_services.append(parsed)
            
            # Only include providers with at least 1 active service (new providers too when include_new)
            if active_services or (include_new and not (category_id or service_id or min_price or max_price)):
                # Apply location filter
                if city and stylist.get("location") and city.lower() not in stylist.get("location", "").lower():
                    continue
                
                # Location: distance from the viewer, home-service reach
                u = stylist.get("users") or {}
                area = area_by_id.get(u.get("area_id"))
                if country and (u.get("country_code") or "NG").upper() != country.upper():
                    continue
                if area_id and u.get("area_id") != area_id:
                    continue
                provider_genders = set(staff_genders_by_biz.get(stylist.get("auth_id"), set()))
                if u.get("gender") in ("male", "female"):
                    provider_genders.add(u["gender"])
                if want_gender and want_gender not in provider_genders:
                    continue
                p_lat = u.get("latitude") if u.get("latitude") is not None else (stylist.get("latitude") if stylist.get("latitude") is not None else (area or {}).get("latitude"))
                p_lng = u.get("longitude") if u.get("longitude") is not None else (stylist.get("longitude") if stylist.get("longitude") is not None else (area or {}).get("longitude"))
                distance_km = None
                if lat is not None and lng is not None and p_lat is not None and p_lng is not None:
                    from locations_routes import haversine_km
                    distance_km = round(haversine_km(lat, lng, p_lat, p_lng), 1)
                radius = stylist.get("travel_radius_km")
                home_in_range = None
                if distance_km is not None and radius:
                    home_in_range = distance_km <= float(radius)

                # Calculate min price
                min_service_price = min(s["price"] for s in active_services) if active_services else 0
                
                # Get primary service (first active service by category)
                primary_service = active_services[0] if active_services else None
                
                providers_with_services.append({
                    "provider_id": provider_id,
                    "name": stylist["users"]["name"] if stylist.get("users") else "Provider",
                    # Phase 1.9 - Show business_name if business type
                    "display_name": stylist.get("business_name") if stylist.get("provider_type") == "business" and stylist.get("business_name") else (stylist["users"]["name"] if stylist.get("users") else "Provider"),
                    "bio": stylist.get("bio"),
                    "location": stylist.get("location"),
                    "area_id": u.get("area_id"),
                    "area_name": (area or {}).get("name"),
                    "gender": u.get("gender") if u.get("gender") in ("male", "female") else None,
                    "available_genders": sorted(provider_genders),
                    "distance_km": distance_km,
                    "travel_radius_km": radius,
                    "travel_fee_per_km": stylist.get("travel_fee_per_km"),
                    "home_service_in_range": home_in_range,
                    # Phase 1.9 - Provider type info
                    "provider_type": stylist.get("provider_type", "individual"),
                    "workspace_photos": [i.get("url") for i in (stylist.get("workspace_images") or [])[:4] if isinstance(i, dict) and i.get("url")] if stylist.get("provider_type") == "business" else [],
                    "business_name": stylist.get("business_name"),
                    "rating": round(rating_sum[stylist["auth_id"]] / rating_cnt[stylist["auth_id"]], 1) if rating_cnt.get(stylist.get("auth_id")) else stylist.get("rating", 0),
                    "review_count": rating_cnt.get(stylist.get("auth_id"), 0),
                    "growth_level": stylist.get("growth_level") or "none",
                    "provider_auth_id": stylist.get("auth_id"),
                    "profile_image_url": stylist.get("profile_image_url"),
                    "created_at": stylist.get("created_at"),
                    "is_verified": stylist.get("is_verified", False),
                    "is_premium": stylist.get("is_premium", False),
                    "is_pro": bool(stylist.get("auth_id") and stylist.get("auth_id") in _pro_auth_ids()),
                    "is_certified": bool(stylist.get("auth_id") and stylist.get("auth_id") in _certified_auth_ids()),
                    "starting_price": min_service_price,
                    "primary_service": primary_service["sub_service_name"] if primary_service else None,
                    "primary_category": primary_service["category_id"] if primary_service else None,
                    "active_service_count": len(active_services),
                    "services": active_services[:5]  # Return first 5 services for preview
                    # Note: Email is NOT included for privacy
                })
        
        # Sort by rating, then by premium status
        if sort == "nearest":
            providers_with_services.sort(key=lambda x: (x["distance_km"] is None, x["distance_km"] or 0, -x["rating"]))
        else:
            providers_with_services.sort(
                key=lambda x: (-x["is_premium"], -x["is_verified"], -x["rating"], x["starting_price"])
            )
        
        return providers_with_services
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to fetch providers: {str(e)}"
        )

@api_router.get("/conversations/summary")
def conversations_summary(auth_id: str = Query(..., description="User's auth_id (UUID)")):
    """One call for the Messages screen: every booking chat of this user with its last
    message, unread count and the other person's name/photo (replaces one request per booking)."""
    try:
        res = supabase.table("bookings").select(
            "id, customer_auth_id, provider_id, stylist_auth_id, status"
        ).or_(f"customer_auth_id.eq.{auth_id},provider_id.eq.{auth_id},stylist_auth_id.eq.{auth_id}").execute()
        bookings = [b for b in (res.data or []) if b.get("status") not in ("canceled", "declined")]
        if not bookings or not check_table_exists("chats"):
            return []
        ids = [b["id"] for b in bookings]
        msgs = supabase.table("chats").select("*").in_("booking_id", ids).order("created_at", desc=True).limit(2000).execute().data or []
        last, unread = {}, {}
        for m in msgs:  # newest first
            bid = m.get("booking_id")
            last.setdefault(bid, m)
            if m.get("receiver_auth_id") == auth_id and not m.get("read"):
                unread[bid] = unread.get(bid, 0) + 1
        convs, counterparts = [], set()
        for b in bookings:
            if b["id"] not in last:
                continue
            provider_uuid = b.get("provider_id") if b.get("provider_id") and not str(b.get("provider_id")).isdigit() else b.get("stylist_auth_id")
            other = provider_uuid if auth_id == b.get("customer_auth_id") else b.get("customer_auth_id")
            if not other:
                continue
            counterparts.add(other)
            convs.append({"booking_id": b["id"], "counterpart_auth_id": other,
                          "last_message": last[b["id"]], "unread_count": unread.get(b["id"], 0)})
        people = {}
        if counterparts:
            ids_list = list(counterparts)

            def _users():
                return supabase.table("users").select("*").in_("auth_id", ids_list).execute().data or []

            def _stylists():
                try:
                    return supabase.table("stylists").select("auth_id, business_name, profile_image_url").in_("auth_id", ids_list).execute().data or []
                except Exception as ex:
                    logging.warning(f"[conversations] stylist lookup failed: {ex}")
                    return []

            # Both lookups only need the id list, so run them side by side.
            with ThreadPoolExecutor(max_workers=2) as pool:
                fu, fs = pool.submit(_users), pool.submit(_stylists)
                users_rows, stylist_rows = fu.result(), fs.result()
            for u in users_rows:
                people[u.get("auth_id")] = {"name": u.get("name"), "avatar": u.get("profile_image_url") or u.get("avatar_url") or u.get("photo_url")}
            for st in stylist_rows:
                cur = people.setdefault(st.get("auth_id"), {})
                cur["name"] = st.get("business_name") or cur.get("name")
                cur["avatar"] = st.get("profile_image_url") or cur.get("avatar")
                cur["verified"] = bool(st.get("is_verified"))
        for c in convs:
            c["counterpart"] = people.get(c["counterpart_auth_id"], {})
        return convs
    except Exception as e:
        logging.error(f"conversations_summary failed: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to load conversations: {e}")


@api_router.get("/time")
def server_time():
    """Accurate UTC time from the server, so clocks in the apps don't depend on a phone clock that is set wrong."""
    now = datetime.now(timezone.utc)
    return {"utc": now.isoformat(), "epoch_ms": int(now.timestamp() * 1000)}


@api_router.get("/providers/{provider_id}/full-profile")
def get_provider_full_profile(provider_id: int):
    """Get full provider profile with all services for booking"""
    try:
        # Get stylist data with user info (only request columns that exist)
        # Note: gender, city, country require Phase 1.9 DB migration
        # "[Errno 11] Resource temporarily unavailable" is a momentary socket hiccup: try again before failing.
        import time as _time
        for _attempt in range(3):
            try:
                stylist_response = supabase.table("stylists").select(
                    "*, users!stylists_user_id_fkey(name, email)"
                ).eq("user_id", provider_id).execute()
                break
            except Exception as _exc:  # noqa: BLE001
                if _attempt == 2 or "temporarily unavailable" not in str(_exc).lower() and "errno 11" not in str(_exc).lower():
                    raise
                _time.sleep(0.4 * (_attempt + 1))
        
        if not stylist_response.data:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Provider not found"
            )
        
        stylist = stylist_response.data[0]
        
        # Try to fetch user's additional fields (gender, city, country) if they exist
        user_extra = {}
        _gone = False
        try:
            user_response = supabase.table("users").select("*").eq(
                "id", stylist.get("user_id")
            ).execute()
            if user_response.data:
                user_data = user_response.data[0]
                _gone = user_data.get("is_deleted") is True
                user_extra = {
                    "gender": user_data.get("gender"),
                    "city": user_data.get("city"),
                    "country": user_data.get("country")
                }
                user_extra["_photo"] = (
                    user_data.get("profile_image_url") or user_data.get("avatar_url") or user_data.get("photo_url")
                )
        except Exception:
            # If columns don't exist, just continue without them
            pass
        if _gone:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Provider not found")
        profile_photo = (
            stylist.get("profile_image_url") or stylist.get("photo_url") or stylist.get("avatar_url")
            or user_extra.pop("_photo", None)
        )
        
        # Get all services
        services_response = supabase.table("services").select("*").eq(
            "stylist_id", provider_id
        ).execute()
        
        services = [parse_service_record(svc) for svc in services_response.data]
        active_services = [s for s in services if s["is_active"]]
        
        # Group services by category
        services_by_category = {}
        for svc in active_services:
            cat_id = svc["category_id"]
            if cat_id not in services_by_category:
                services_by_category[cat_id] = []
            services_by_category[cat_id].append(svc)
        
        return {
            "provider_id": provider_id,
            "auth_id": stylist.get("auth_id"),
            "name": stylist["users"]["name"] if stylist.get("users") else "Provider",
            # Phase 1.9 - Show business_name if business type
            "display_name": stylist.get("business_name") if stylist.get("provider_type") == "business" and stylist.get("business_name") else (stylist["users"]["name"] if stylist.get("users") else "Provider"),
            "profile_image_url": profile_photo,
            "photo_url": profile_photo,
            "is_pro": bool(stylist.get("auth_id") and stylist.get("auth_id") in _pro_auth_ids()),
            "is_certified": bool(stylist.get("auth_id") and stylist.get("auth_id") in _certified_auth_ids()),
            **_certification_label(stylist.get("auth_id")),
            "bio": stylist.get("bio"),
            "location": stylist.get("location"),
            # Phase 1.9 - Provider type info
            "provider_type": stylist.get("provider_type", "individual"),
                    "workspace_photos": [i.get("url") for i in (stylist.get("workspace_images") or [])[:4] if isinstance(i, dict) and i.get("url")] if stylist.get("provider_type") == "business" else [],
            "business_name": stylist.get("business_name"),
            # Phase 1.9 - Gender (public metadata, if column exists)
            "gender": user_extra.get("gender"),
            "rating": stylist.get("rating", 0),
            "is_verified": stylist.get("is_verified", False),
            "is_premium": stylist.get("is_premium", False),
            "travel_available": stylist.get("travel_available", False),
            "travel_fee_per_km": stylist.get("travel_fee_per_km", 0),
            "travel_radius_km": stylist.get("travel_radius_km"),
            "total_services": len(active_services),
            "services": active_services,
            "services_by_category": services_by_category
            # Note: Email is NOT included for privacy
        }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to fetch provider profile: {str(e)}"
        )


# ==================== AUTO PROVIDER REGISTRATION ====================

@api_router.post("/providers/register")
def register_provider(user_id: int, hourly_rate: float = 0.0, bio: str = None, location: str = None):
    """Register a user as a provider (creates stylist profile and updates user role)"""
    try:
        # Check if user exists
        user = supabase.table("users").select("*").eq("id", user_id).execute()
        if not user.data:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="User not found"
            )
        
        # Check if already a provider
        existing_stylist = supabase.table("stylists").select("*").eq("user_id", user_id).execute()
        if existing_stylist.data:
            return {"message": "User is already registered as a provider", "provider": existing_stylist.data[0]}
        
        # Create stylist profile
        stylist_dict = {
            "user_id": user_id,
            "hourly_rate": hourly_rate,
            "is_verified": False,
            "is_premium": False,
            "bio": bio,
            "location": location,
            # Link the provider row to the login (auth_id) and keep the Business type chosen at sign up.
            "auth_id": user.data[0].get("auth_id"),
            "provider_type": "business" if user.data[0].get("account_type") == "business" else "individual",
        }
        
        stylist_response = supabase.table("stylists").insert(stylist_dict).execute()
        
        # Update user role to stylist
        supabase.table("users").update({"role": "stylist"}).eq("id", user_id).execute()
        
        return {
            "message": "Successfully registered as provider",
            "provider": stylist_response.data[0]
        }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to register provider: {str(e)}"
        )


# ==================== PROVIDER AVAILABILITY ENDPOINTS (Phase 2.0) ====================

def validate_time_range(start_time: str, end_time: str) -> bool:
    """Validate that start_time < end_time"""
    if not start_time or not end_time:
        return False
    start = datetime.strptime(start_time, '%H:%M')
    end = datetime.strptime(end_time, '%H:%M')
    return start < end

def time_to_minutes(time_str: str) -> int:
    """Convert HH:MM or HH:MM:SS to minutes since midnight"""
    parts = time_str.split(':')
    h = int(parts[0])
    m = int(parts[1]) if len(parts) > 1 else 0
    return h * 60 + m

def minutes_to_time(minutes: int) -> str:
    """Convert minutes since midnight to HH:MM"""
    h = minutes // 60
    m = minutes % 60
    return f"{h:02d}:{m:02d}"

_TABLE_EXISTS_CACHE: set = set()

def check_table_exists(table_name: str) -> bool:
    """Check if a Supabase table exists by attempting a query (positive results cached:
    this ran a real database query on every request, several times per request)."""
    if table_name in _TABLE_EXISTS_CACHE:
        return True
    try:
        supabase.table(table_name).select("*").limit(1).execute()
        _TABLE_EXISTS_CACHE.add(table_name)
        return True
    except Exception as e:
        es = str(e).lower()
        if "does not exist" in es or "42p01" in es or "pgrst205" in es or "could not find the table" in es:
            return False
        # Table exists but might have other issues
        return True

async def get_provider_auth_id(user_id: int) -> Optional[str]:
    """Get the auth_id (UUID) for a provider from their user_id (integer)"""
    try:
        response = supabase.table("users").select("auth_id").eq("id", user_id).execute()
        if response.data:
            return response.data[0].get("auth_id")
        return None
    except Exception:
        return None


@api_router.get("/providers/{provider_id}/availability", response_model=AvailabilityResponse)
async def get_provider_availability(provider_id: int):
    """Get provider's weekly availability, exceptions, and booking rules"""
    try:
        # Get the provider's auth_id (UUID) from their user_id (integer)
        provider_uuid = await get_provider_auth_id(provider_id)
        if not provider_uuid:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Provider not found"
            )
        
        # Check if tables exist
        if not check_table_exists("provider_availability"):
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="provider_availability table does not exist. Please run migrations."
            )
        
        # Get weekly availability using UUID
        weekly_response = supabase.table("provider_availability").select("*").eq(
            "provider_id", provider_uuid
        ).order("day_of_week").execute()
        weekly = weekly_response.data or []
        
        # Get exceptions
        exceptions = []
        if check_table_exists("provider_availability_exceptions"):
            exc_response = supabase.table("provider_availability_exceptions").select("*").eq(
                "provider_id", provider_uuid
            ).order("date").execute()
            exceptions = exc_response.data or []
        
        # Get booking rules
        rules = {
            "max_sessions_per_day": 6,
            "min_notice_minutes": 0,
            "slot_step_minutes": 30
        }
        if check_table_exists("provider_booking_rules"):
            rules_response = supabase.table("provider_booking_rules").select("*").eq(
                "provider_id", provider_uuid
            ).execute()
            if rules_response.data:
                rules = rules_response.data[0]
        
        return {
            "weekly": weekly,
            "exceptions": exceptions,
            "rules": rules
        }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to fetch availability: {str(e)}"
        )


@api_router.post("/providers/{provider_id}/availability")
async def set_provider_availability(provider_id: int, request: WeeklyAvailabilityRequest):
    """Set provider's weekly availability (upsert)"""
    try:
        # Get the provider's auth_id (UUID)
        provider_uuid = await get_provider_auth_id(provider_id)
        if not provider_uuid:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Provider not found"
            )
        
        if not check_table_exists("provider_availability"):
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="provider_availability table does not exist. Please run migrations."
            )
        
        # Validate time ranges for active days
        for avail in request.weekly:
            if avail.is_active:
                if not avail.start_time or not avail.end_time:
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail=f"Day {avail.day_of_week}: start_time and end_time required when is_active=true"
                    )
                if not validate_time_range(avail.start_time, avail.end_time):
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail=f"Day {avail.day_of_week}: start_time must be before end_time"
                    )
        
        # Delete existing availability for this provider
        supabase.table("provider_availability").delete().eq("provider_id", provider_uuid).execute()
        
        # Insert new availability rows (only for active days with times)
        rows_to_insert = []
        for avail in request.weekly:
            if avail.is_active and avail.start_time and avail.end_time:
                rows_to_insert.append({
                    "provider_id": provider_uuid,
                    "day_of_week": avail.day_of_week,
                    "start_time": avail.start_time,
                    "end_time": avail.end_time,
                    "is_active": True
                })
        
        if rows_to_insert:
            supabase.table("provider_availability").insert(rows_to_insert).execute()
        
        return {"message": "Availability updated successfully", "count": len(rows_to_insert)}
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to update availability: {str(e)}"
        )


@api_router.post("/providers/{provider_id}/exceptions")
async def set_provider_exceptions(provider_id: int, request: ExceptionsRequest):
    """Set provider's availability exceptions (upsert by date)"""
    try:
        # Get the provider's auth_id (UUID)
        provider_uuid = await get_provider_auth_id(provider_id)
        if not provider_uuid:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Provider not found"
            )
        
        if not check_table_exists("provider_availability_exceptions"):
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="provider_availability_exceptions table does not exist. Please run migrations."
            )
        
        # Validate time ranges when not marking full day unavailable
        for exc in request.exceptions:
            if not exc.is_unavailable:
                if exc.start_time and exc.end_time:
                    if not validate_time_range(exc.start_time, exc.end_time):
                        raise HTTPException(
                            status_code=status.HTTP_400_BAD_REQUEST,
                            detail=f"Date {exc.date}: start_time must be before end_time"
                        )
        
        # Process each exception (upsert by provider_id + date)
        for exc in request.exceptions:
            # Try to find existing exception
            existing = supabase.table("provider_availability_exceptions").select("id").eq(
                "provider_id", provider_uuid
            ).eq("date", exc.date).execute()
            
            row_data = {
                "provider_id": provider_uuid,
                "date": exc.date,
                "is_unavailable": exc.is_unavailable,
                "start_time": exc.start_time if not exc.is_unavailable else None,
                "end_time": exc.end_time if not exc.is_unavailable else None,
                "note": exc.note
            }
            
            if existing.data:
                # Update existing
                supabase.table("provider_availability_exceptions").update(row_data).eq(
                    "id", existing.data[0]["id"]
                ).execute()
            else:
                # Insert new
                supabase.table("provider_availability_exceptions").insert(row_data).execute()
        
        return {"message": "Exceptions updated successfully", "count": len(request.exceptions)}
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to update exceptions: {str(e)}"
        )


@api_router.post("/providers/{provider_id}/rules")
async def set_provider_rules(provider_id: int, request: BookingRules):
    """Set provider's booking rules (upsert)"""
    try:
        # Get the provider's auth_id (UUID)
        provider_uuid = await get_provider_auth_id(provider_id)
        if not provider_uuid:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Provider not found"
            )
        
        if not check_table_exists("provider_booking_rules"):
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="provider_booking_rules table does not exist. Please run migrations."
            )
        
        row_data = {
            "provider_id": provider_uuid,
            "max_sessions_per_day": request.max_sessions_per_day,
            "min_notice_minutes": request.min_notice_minutes,
            "slot_step_minutes": request.slot_step_minutes
        }
        
        # Check if rules exist for this provider (select provider_id since table may not have id column)
        existing = supabase.table("provider_booking_rules").select("provider_id").eq(
            "provider_id", provider_uuid
        ).execute()
        
        if existing.data:
            # Update existing - use upsert to handle update gracefully
            supabase.table("provider_booking_rules").upsert(
                row_data, on_conflict="provider_id"
            ).execute()
        else:
            # Insert new
            supabase.table("provider_booking_rules").insert(row_data).execute()
        
        return {"message": "Booking rules updated successfully", "rules": row_data}
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to update booking rules: {str(e)}"
        )


def _event_booked_on(provider_auth_id: str, day: str) -> bool:
    """True when an event planner has an ACCEPTED event quote on this date and the client has already paid
    (deposit or full payment held/released). That day is taken by the event, so no new bookings are offered.
    A quote that is only requested/quoted, or accepted but unpaid, does not block anything."""
    try:
        quotes = supabase.table("event_quotes").select("id").eq("provider_auth_id", provider_auth_id).eq("event_date", day).eq("status", "accepted").execute().data or []
        if not quotes:
            return False
        paid = supabase.table("event_quote_payments").select("id").in_("quote_id", [q["id"] for q in quotes]).in_("status", ["paid", "released"]).limit(1).execute().data or []
        return bool(paid)
    except Exception as exc:  # tables missing (older database) -> no block
        logging.debug(f"event date check skipped: {exc}")
        return False


async def _get_available_slots_internal(
    provider_id: int,
    requested_date: str,
    service_duration: int,
    staff_id: Optional[int] = None
) -> dict:
    """Internal function to get available booking slots - no FastAPI dependencies.

    Phase 4 - Multi-staff:
      When ``staff_id`` is provided, slots/conflicts/max-sessions are computed
      against THAT staff member only, using the staff's own weekly availability
      (falling back to provider availability if no staff schedule is set).
      When ``staff_id`` is None, behavior is unchanged from before.
    """
    # Get the provider's auth_id (UUID)
    provider_uuid = await get_provider_auth_id(provider_id)
    if not provider_uuid:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Provider not found"
        )
    
    # Validate date format
    try:
        target_date = datetime.strptime(requested_date, '%Y-%m-%d').date()
    except ValueError:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Date must be in YYYY-MM-DD format"
        )
    
    # Get day of week (0=Monday in Python, but we use 0=Sunday)
    # Python: Monday=0, Sunday=6; We need: Sunday=0, Saturday=6
    python_dow = target_date.weekday()  # Monday=0
    day_of_week = (python_dow + 1) % 7  # Convert to Sunday=0
    
    # Initialize default working window
    working_start = None
    working_end = None
    is_available = False
    
    # Check if availability table exists
    if not check_table_exists("provider_availability"):
        # No availability table - return empty (or could return all day available)
        return {"date": requested_date, "slots": [], "timezone": "UTC"}
    
    # Get weekly availability for this day using UUID
    weekly_response = supabase.table("provider_availability").select("*").eq(
        "provider_id", provider_uuid
    ).eq("day_of_week", day_of_week).execute()
    
    if weekly_response.data:
        weekly = weekly_response.data[0]
        is_available = weekly.get("is_active", False)
        working_start = weekly.get("start_time")
        working_end = weekly.get("end_time")
        # Handle time format from DB (might be HH:MM:SS)
        if working_start and len(working_start) > 5:
            working_start = working_start[:5]
        if working_end and len(working_end) > 5:
            working_end = working_end[:5]

    # Phase 4 - Multi-staff: if a staff_id is supplied AND staff has its own
    # weekly availability row for this day, that overrides the provider's window.
    if staff_id and check_table_exists("staff_availability"):
        try:
            sa_resp = supabase.table("staff_availability").select("*").eq(
                "staff_id", staff_id
            ).eq("day_of_week", day_of_week).execute()
            if sa_resp.data:
                sa = sa_resp.data[0]
                is_available = bool(sa.get("is_available", False))
                if sa.get("start_time"):
                    s = sa["start_time"]
                    working_start = s[:5] if len(s) > 5 else s
                if sa.get("end_time"):
                    e = sa["end_time"]
                    working_end = e[:5] if len(e) > 5 else e
        except Exception as ex:
            logging.warning(f"staff_availability lookup failed: {ex}")
    
    if not is_available:
        return {"date": requested_date, "slots": [], "timezone": "UTC"}

    # An event this planner has been paid for takes the whole day
    if _event_booked_on(provider_uuid, requested_date):
        return {"date": requested_date, "slots": [], "timezone": "UTC", "blocked_reason": "event"}
    
    # Check for exception on this date
    if check_table_exists("provider_availability_exceptions"):
        exc_response = supabase.table("provider_availability_exceptions").select("*").eq(
            "provider_id", provider_uuid
        ).eq("date", requested_date).execute()
        
        if exc_response.data:
            exception = exc_response.data[0]
            if exception.get("is_unavailable", False):
                # Full day off
                return {"date": requested_date, "slots": [], "timezone": "UTC"}
            # Override working window if custom hours provided
            if exception.get("start_time"):
                working_start = exception["start_time"]
            if exception.get("end_time"):
                working_end = exception["end_time"]
    
    if not working_start or not working_end:
        return {"date": requested_date, "slots": [], "timezone": "UTC"}
    
    # Get booking rules
    slot_step = 30
    min_notice = 0
    max_sessions = 6
    
    if check_table_exists("provider_booking_rules"):
        rules_response = supabase.table("provider_booking_rules").select("*").eq(
            "provider_id", provider_uuid
        ).execute()
        if rules_response.data:
            rules = rules_response.data[0]
            slot_step = rules.get("slot_step_minutes", 30)
            min_notice = rules.get("min_notice_minutes", 0)
            max_sessions = rules.get("max_sessions_per_day", 6)
    
    # Get existing bookings for this provider and date
    existing_bookings = []
    if check_table_exists("bookings"):
        # Bookings table uses UUID for provider_id
        bq = supabase.table("bookings").select("*").eq(
            "provider_id", provider_uuid
        ).eq("booking_date", requested_date).in_(
            "status", ["pending", "confirmed"]
        )
        # Phase 4: if staff_id provided, only count conflicts for that staff member.
        # Bookings with NULL staff_id under a business with multiple staff are
        # treated as provider-wide and DO conflict with any staff slot.
        if staff_id:
            try:
                bq = bq.or_(f"staff_id.eq.{staff_id},staff_id.is.null")
            except Exception:
                pass
        bookings_response = bq.execute()
        existing_bookings = bookings_response.data or []
    
    # Bookings with no time (creator projects) take no calendar time and don't count towards the daily session limit
    existing_bookings = [b for b in existing_bookings if b.get("booking_time")]

    # Check max sessions limit
    if len(existing_bookings) >= max_sessions:
        return {"date": requested_date, "slots": [], "timezone": "UTC"}
    
    # Build list of booked time ranges
    booked_ranges = []
    for booking in existing_bookings:
        booking_time = booking.get("booking_time")
        if booking_time:
            # Get duration from booking or use the requested service_duration as fallback
            duration = booking.get("service_duration_minutes") or booking.get("duration_minutes") or service_duration
            start_mins = time_to_minutes(booking_time)
            end_mins = start_mins + duration
            booked_ranges.append((start_mins, end_mins))
    
    # Generate slots
    now = datetime.utcnow()
    today = now.date()
    current_time_mins = now.hour * 60 + now.minute
    
    window_start = time_to_minutes(working_start)
    window_end = time_to_minutes(working_end)
    
    slots = []
    slot_time = window_start
    
    # Long services (events, weddings: 3-12 hours) can run past the provider's working hours, so they only
    # need to START inside the working day (with at least an hour left). Shorter services must fit fully.
    # Clash checks below still use the full duration.
    LONG_SERVICE_MINUTES = 180
    latest_start = (window_end - 60) if service_duration >= LONG_SERVICE_MINUTES else (window_end - service_duration)
    while slot_time <= latest_start:
        slot_end = slot_time + service_duration
        
        # Check min notice (only for today)
        if target_date == today:
            earliest_allowed = current_time_mins + min_notice
            if slot_time < earliest_allowed:
                slot_time += slot_step
                continue
        elif target_date < today:
            # Date is in the past
            return {"date": requested_date, "slots": [], "timezone": "UTC"}
        
        # Check for overlap with existing bookings
        has_conflict = False
        for booked_start, booked_end in booked_ranges:
            # Overlap if: slot_start < booked_end AND slot_end > booked_start
            if slot_time < booked_end and slot_end > booked_start:
                has_conflict = True
                break
        
        if not has_conflict:
            slots.append(minutes_to_time(slot_time))
        
        slot_time += slot_step
    
    return {"date": requested_date, "slots": slots, "timezone": "UTC"}


@api_router.get("/providers/{provider_id}/available-slots")
async def get_available_slots(
    provider_id: int,
    date: str = Query(..., description="Date in YYYY-MM-DD format"),
    service_duration: int = Query(..., ge=10, description="Service duration in minutes"),
    staff_id: Optional[int] = Query(None, description="Optional staff member id (Phase 4)")
):
    """Get available booking slots for a provider on a specific date.

    If ``staff_id`` is given, slots are computed for that staff member only.
    """
    try:
        return await _get_available_slots_internal(provider_id, date, service_duration, staff_id)
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Failed to get available slots: {str(e)}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to get available slots: {str(e)}"
        )


# ==================== BOOKING VALIDATION ENDPOINT ====================

class BookingCreate(BaseModel):
    provider_id: int
    customer_id: Optional[int] = None  # Legacy - now optional
    customer_auth_id: Optional[str] = None  # New - customer's auth UUID
    service_ids: List[int] = Field(default_factory=list)
    booking_date: Optional[str] = None  # YYYY-MM-DD
    booking_time: Optional[str] = None  # HH:MM
    service_duration_minutes: Optional[int] = None
    notes: Optional[str] = None
    status: str = "pending"
    # Phase 4 - Multi-staff: which staff member is assigned (business providers only).
    # Optional & nullable - existing single-provider bookings continue to work unchanged.
    staff_id: Optional[int] = None
    # Home service (phase35): where the service happens
    service_mode: Optional[str] = "in_store"  # in_store | home
    customer_address: Optional[str] = Field(None, max_length=300)
    customer_latitude: Optional[float] = None
    customer_longitude: Optional[float] = None
    bundle_id: Optional[int] = None  # a provider package: the services below are sold at the package price
    travel_rate_id: Optional[int] = None  # a provider's flat-rate travel destination (phase86); replaces the per-km fee


def _home_quote(provider_user_id: int, lat: float, lng: float) -> dict:
    """Can this provider come to (lat, lng)? Distance, range check and travel fee."""
    from locations_routes import haversine_km
    st = supabase.table("stylists").select("*").eq("user_id", provider_user_id).limit(1).execute().data
    if not st:
        return {"available": False, "reason": "Provider not found"}
    stylist = st[0]
    radius = stylist.get("travel_radius_km")
    if not radius:
        return {"available": False, "reason": "This provider doesn't offer home visits"}
    user = (supabase.table("users").select("latitude, longitude, area_id").eq("id", provider_user_id).limit(1).execute().data or [{}])[0]
    p_lat, p_lng = user.get("latitude"), user.get("longitude")
    if p_lat is None or p_lng is None:
        p_lat, p_lng = stylist.get("latitude"), stylist.get("longitude")
    if (p_lat is None or p_lng is None) and user.get("area_id"):
        a = (supabase.table("service_areas").select("latitude, longitude").eq("id", user["area_id"]).limit(1).execute().data or [None])[0]
        if a:
            p_lat, p_lng = a["latitude"], a["longitude"]
    if p_lat is None or p_lng is None:
        return {"available": False, "reason": "This provider hasn't set their location yet"}
    distance = round(haversine_km(lat, lng, float(p_lat), float(p_lng)), 1)
    fee_per_km = float(stylist.get("travel_fee_per_km") or 0)
    in_range = distance <= float(radius)
    return {
        "available": in_range,
        "in_range": in_range,
        "distance_km": distance,
        "radius_km": float(radius),
        "travel_fee": round(distance * fee_per_km, 2) if in_range else 0,
        "reason": None if in_range else f"You're {distance} km away. This provider travels up to {float(radius):g} km.",
    }


class HomeQuoteInput(BaseModel):
    provider_id: int
    latitude: float = Field(..., ge=-90, le=90)
    longitude: float = Field(..., ge=-180, le=180)


@api_router.post("/bookings/home-quote")
def home_service_quote(payload: HomeQuoteInput):
    """Distance, range and travel fee for a home visit, shown before the customer books."""
    return _home_quote(payload.provider_id, payload.latitude, payload.longitude)


# ---- Address lookup: lets a customer book a home visit to ANY typed address (home, office, another city) ----
_GEOCODE_CACHE: dict = {}
_GEOCODE_LAST = {"t": 0.0}


class GeocodeInput(BaseModel):
    address: str = Field(..., min_length=5, max_length=300)


@api_router.post("/geocode/address")
async def geocode_address(payload: GeocodeInput):
    """Typed address -> coordinates (OpenStreetMap Nominatim). Used to check distance and travel fee."""
    import httpx, time, asyncio
    q = " ".join(payload.address.split())
    key = q.lower()
    if key in _GEOCODE_CACHE:
        return _GEOCODE_CACHE[key]
    countries = os.environ.get("GEOCODE_COUNTRIES", "ng")
    # Nominatim allows ~1 request/second
    wait = 1.1 - (_clock.time() - _GEOCODE_LAST["t"])
    if wait > 0:
        await asyncio.sleep(wait)
    _GEOCODE_LAST["t"] = _clock.time()
    rows = None
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            r = await client.get(
                "https://nominatim.openstreetmap.org/search",
                params={"q": q, "format": "jsonv2", "limit": 1, "countrycodes": countries, "addressdetails": 0},
                headers={"User-Agent": "iStylist/1.0 (support@istylist.online)"},
            )
        if r.status_code == 200:
            rows = r.json()
        else:
            logging.warning(f"geocode: nominatim returned {r.status_code}")
    except Exception as e:
        logging.warning(f"geocode: nominatim failed: {e}")
    if not rows:
        # Backup lookup (Photon / OpenStreetMap data) when the first service is busy, blocks us, or finds nothing
        try:
            allowed = {c.strip().upper() for c in countries.split(",") if c.strip()}
            async with httpx.AsyncClient(timeout=8.0) as client:
                pr = await client.get("https://photon.komoot.io/api/", params={"q": q, "limit": 5}, headers={"User-Agent": "iStylist/1.0 (support@istylist.online)"})
            if pr.status_code == 200:
                rows = rows or []
                for f in pr.json().get("features", []):
                    props = f.get("properties", {})
                    if allowed and str(props.get("countrycode", "")).upper() not in allowed:
                        continue
                    lon, lat = f["geometry"]["coordinates"][:2]
                    label = ", ".join(str(props[k]) for k in ("name", "street", "district", "city", "state") if props.get(k))
                    rows = [{"lat": lat, "lon": lon, "display_name": label or q}]
                    break
            else:
                logging.warning(f"geocode: photon returned {pr.status_code}")
        except Exception as e:
            logging.warning(f"geocode: photon failed: {e}")
    if rows is None:
        raise HTTPException(status_code=502, detail="Address lookup is unavailable right now. Use 'Use my current location' instead.")
    if not rows:
        out = {"found": False, "message": "We couldn't find that address. Add the area or city (for example: 'Orchid Road, Lekki, Lagos'), or use your current location."}
    else:
        top = rows[0]
        out = {"found": True, "latitude": float(top["lat"]), "longitude": float(top["lon"]), "label": top.get("display_name", q)}
        _GEOCODE_CACHE[key] = out
        if len(_GEOCODE_CACHE) > 500:
            _GEOCODE_CACHE.pop(next(iter(_GEOCODE_CACHE)))
    return out


_PRIVATE_UNTIL_CONFIRMED = ("pending_payment", "pending", "declined", "canceled")


def _hide_home_address_until_confirmed(enriched: dict) -> dict:
    """The customer's exact address and pin are revealed to the provider only once the booking is confirmed."""
    if enriched.get("status") in _PRIVATE_UNTIL_CONFIRMED:
        for key in ("customer_address", "customer_latitude", "customer_longitude"):
            enriched.pop(key, None)
    return enriched


@api_router.post("/bookings", status_code=status.HTTP_201_CREATED)
async def create_booking(booking: BookingCreate):
    """Create a new booking with optional slot validation"""
    try:
        # Get the provider's auth_id (UUID) for the bookings table
        provider_uuid = await get_provider_auth_id(booking.provider_id)
        if not provider_uuid:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Provider not found"
            )

        provider_status = supabase.table("users").select("moderation_status").eq(
            "auth_id", provider_uuid
        ).limit(1).execute()
        if provider_status.data and provider_status.data[0].get("moderation_status") in {"suspended", "deactivated"}:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="This provider is not accepting new bookings"
            )

        # Phase 4 - Multi-staff: validate staff_id belongs to this provider and is active
        if booking.staff_id is not None:
            if not check_table_exists("staff"):
                raise HTTPException(
                    status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                    detail="staff table does not exist. Please run the multi-staff migration."
                )
            staff_check = supabase.table("staff").select("id, business_auth_id, is_active").eq(
                "id", booking.staff_id
            ).execute()
            if not staff_check.data:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail=f"Staff member {booking.staff_id} not found"
                )
            srow = staff_check.data[0]
            if srow.get("business_auth_id") != provider_uuid:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Staff member does not belong to this provider"
                )
            if not srow.get("is_active", True):
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Selected staff member is not available"
                )

        # Determine customer_auth_id - prefer direct UUID, fallback to lookup
        customer_auth_id = booking.customer_auth_id
        if not customer_auth_id and booking.customer_id:
            # Lookup auth_id from user's integer ID
            user_response = supabase.table("users").select("auth_id").eq("id", booking.customer_id).execute()
            if user_response.data:
                customer_auth_id = user_response.data[0].get("auth_id")

        # Content Creator deliverable packages (videos, photos, editing...) take days, not a time slot: no slot check, no
        # calendar time blocked. The date sent is the client's "needed by" date. Event coverage still books a real time.
        is_project = False
        if booking.service_ids:
            try:
                from creator_routes import category_kind, creator_limits, active_project_count
                cats = supabase.table("services").select("category").in_("id", booking.service_ids).execute().data or []
                kinds = {category_kind(c.get("category")) for c in cats}
                is_project = bool(kinds) and kinds == {"project"}
                if "project" in kinds and "event" in kinds:
                    raise HTTPException(status_code=400, detail="Book event coverage separately from content packages.")
                if is_project:
                    lim = creator_limits(supabase, provider_uuid)
                    if active_project_count(supabase, provider_uuid) >= lim["max_active_projects"]:
                        raise HTTPException(status_code=409, detail="This creator is fully booked with projects right now. Please check back soon.")
                    if booking.booking_date:
                        from datetime import date as _d, timedelta as _td
                        earliest = _d.today() + _td(days=lim["turnaround_days"])
                        if booking.booking_date < earliest.isoformat():
                            raise HTTPException(status_code=400, detail=f"This package takes about {lim['turnaround_days']} days. Choose a date on or after {earliest.isoformat()}.")
            except HTTPException:
                raise
            except Exception as exc:
                logging.info(f"[creator] project check skipped: {exc}")
        if is_project:
            booking.booking_time = None

        # If booking_date and booking_time are provided, validate availability
        if booking.booking_date and booking.booking_time:
            # Validate time format
            if not re.match(r'^([01]?[0-9]|2[0-3]):[0-5][0-9]$', booking.booking_time):
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="booking_time must be in HH:MM format"
                )

            # Get service duration (from request or calculate from services)
            # Note: service_ids are actually services.id values (the services table used by providers)
            service_duration = booking.service_duration_minutes
            if not service_duration and booking.service_ids:
                # Calculate total duration from selected services
                services_response = supabase.table("services").select("duration").in_(
                    "id", booking.service_ids
                ).execute()
                if services_response.data:
                    service_duration = sum(s.get("duration", 60) or 60 for s in services_response.data)

            service_duration = service_duration or 60  # Default to 60 minutes

            # Check if the slot is available (staff-scoped if staff_id supplied)
            slots_response = await _get_available_slots_internal(
                provider_id=booking.provider_id,
                requested_date=booking.booking_date,
                service_duration=service_duration,
                staff_id=booking.staff_id
            )

            if booking.booking_time not in slots_response["slots"]:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="Selected time is no longer available. Please choose another slot."
                )

            # The customer can't be booked in two places at once
            from booking_overlap import assert_customer_free
            assert_customer_free(
                supabase, customer_auth_id, booking.booking_date, booking.booking_time, service_duration,
                is_home=(booking.service_mode or "in_store") == "home",
            )
        
        # Check if bookings table exists
        if not check_table_exists("bookings"):
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="bookings table does not exist. Please run migrations."
            )
        
        # Build booking data - use UUIDs for both provider and customer
        booking_data = {
            "provider_id": provider_uuid,
            "status": booking.status
        }
        
        # Set customer_auth_id (UUID) - primary identifier
        if customer_auth_id:
            booking_data["customer_auth_id"] = customer_auth_id
        
        # Also set customer_id (integer) for backward compatibility
        if booking.customer_id:
            booking_data["customer_id"] = booking.customer_id
        
        if booking.notes:
            enforce_no_contact_sharing(booking.notes)
            booking_data["notes"] = booking.notes
        if booking.booking_date:
            booking_data["booking_date"] = booking.booking_date
        if booking.booking_time:
            booking_data["booking_time"] = booking.booking_time
        # Phase 4 - Multi-staff: persist staff_id when provided
        if booking.staff_id is not None:
            booking_data["staff_id"] = booking.staff_id
        
        # Home service: customer's pin must be inside the provider's range; the fee is worked out here, not trusted from the client
        if (booking.service_mode or "in_store") == "home":
            flat_rate = None
            if booking.travel_rate_id:
                from travel_rate_routes import lookup_rate
                flat_rate = lookup_rate(supabase, booking.provider_id, booking.travel_rate_id)
                if not flat_rate:
                    raise HTTPException(status_code=400, detail="That travel destination is no longer offered. Please choose again.")
                if not (booking.customer_address or "").strip():
                    raise HTTPException(status_code=400, detail="Add your address for the visit")
            elif booking.customer_latitude is None or booking.customer_longitude is None or not (booking.customer_address or "").strip():
                raise HTTPException(status_code=400, detail="Add your address and share your location for a home visit")
            if booking.service_ids:
                svc_rows = supabase.table("services").select("*").in_("id", booking.service_ids).execute().data or []
                if any(not parse_service_record(r)["home_service"] for r in svc_rows):
                    raise HTTPException(status_code=400, detail="One of the selected services isn't offered as a home visit")
            quote = None
            if not flat_rate:
                quote = _home_quote(booking.provider_id, booking.customer_latitude, booking.customer_longitude)
                if not quote.get("available"):
                    raise HTTPException(status_code=400, detail=quote.get("reason") or "This provider can't visit that location")
            area_name = None
            try:
                if flat_rate:
                    raise StopIteration
                from locations_routes import haversine_km
                areas = supabase.table("service_areas").select("name, latitude, longitude").eq("active", True).execute().data or []
                if areas:
                    area_name = min(areas, key=lambda a: haversine_km(booking.customer_latitude, booking.customer_longitude, a["latitude"], a["longitude"]))["name"]
            except StopIteration:
                pass
            except Exception:
                pass
            booking_data.update({
                "service_mode": "home",
                "customer_address": booking.customer_address.strip(),
                "customer_latitude": booking.customer_latitude,
                "customer_longitude": booking.customer_longitude,
                "customer_area": flat_rate["destination"] if flat_rate else area_name,
                "travel_distance_km": None if flat_rate else quote["distance_km"],
                "travel_fee": float(flat_rate["fee"]) if flat_rate else quote["travel_fee"],
            })

        # Insert booking
        result = supabase.table("bookings").insert(booking_data).execute()
        
        if not result.data:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Failed to create booking"
            )
        
        # Link services to booking if service_ids provided
        # Note: service_ids from frontend are services.id values from the 'services' table
        if booking.service_ids and check_table_exists("booking_services"):
            booking_id = result.data[0]["id"]
            
            # Fetch the services to validate and get price/duration
            services_response = supabase.table("services").select(
                "id, price, duration"
            ).in_("id", booking.service_ids).execute()
            
            if not services_response.data:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Selected services not found"
                )
            
            # Create a lookup map for validation
            service_lookup = {s["id"]: s for s in services_response.data}
            
            # Check if provider_services table exists and has a FK constraint
            # If provider_services table exists, try to look up matching provider_service_ids
            provider_service_lookup = {}
            if check_table_exists("provider_services"):
                # Try to find matching entries in provider_services
                # provider_services may have provider_id (int or uuid) and service_id (varchar or int)
                try:
                    ps_response = supabase.table("provider_services").select(
                        "id, provider_id, service_id"
                    ).execute()
                    
                    # Build lookup by provider_id + service_id combo
                    for ps in ps_response.data or []:
                        # Create keys for both string and int service_id matching
                        key1 = f"{ps.get('provider_id')}:{ps.get('service_id')}"
                        provider_service_lookup[key1] = ps["id"]
                except Exception as e:
                    logging.warning(f"Could not query provider_services: {e}")
            
            # Validate all selected services exist
            service_links = []
            for sid in booking.service_ids:
                service = service_lookup.get(sid)
                if not service:
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail=f"Service with id {sid} not found for this provider"
                    )
                
                # Build booking_services row
                service_link = {
                    "booking_id": booking_id,
                    "service_id": sid,  # This is the services.id
                    "price": service.get("price"),
                    "duration_minutes": service.get("duration")
                }
                
                # Try to find matching provider_service_id if available
                # Check multiple key formats for compatibility
                ps_id = None
                key_candidates = [
                    f"{booking.provider_id}:{sid}",  # provider_id:service_id (int:int)
                    f"{provider_uuid}:{sid}",  # provider_uuid:service_id (uuid:int)
                    f"{booking.provider_id}:{str(sid)}",  # int:string
                    f"{provider_uuid}:{str(sid)}",  # uuid:string
                ]
                for key in key_candidates:
                    if key in provider_service_lookup:
                        ps_id = provider_service_lookup[key]
                        break
                
                if ps_id:
                    service_link["provider_service_id"] = ps_id
                
                service_links.append(service_link)
            
            if booking.bundle_id:
                # Package: same services, one price. Spread the package price over the lines so the total matches exactly.
                bd = (supabase.table("service_bundles").select("*").eq("id", booking.bundle_id).eq("active", True).limit(1).execute().data or [None])[0]
                if not bd or int(bd["provider_id"]) != int(booking.provider_id) or sorted(int(x) for x in bd["service_ids"]) != sorted(set(int(x) for x in booking.service_ids)):
                    raise HTTPException(status_code=400, detail="That package is no longer available. Please choose again.")
                full = sum(float(l.get("price") or 0) for l in service_links)
                target = min(float(bd["price"]), full)
                if full > 0:
                    running = 0.0
                    for i, l in enumerate(service_links):
                        if i == len(service_links) - 1:
                            l["price"] = round(target - running, 2)
                        else:
                            l["price"] = round(float(l.get("price") or 0) * target / full, 2)
                            running += l["price"]
                try:
                    supabase.table("bookings").update({"bundle_id": booking.bundle_id}).eq("id", booking_id).execute()
                except Exception:  # noqa: BLE001  (column not added yet)
                    pass
            try:
                supabase.table("booking_services").insert(service_links).execute()
            except Exception as insert_error:
                error_str = str(insert_error)
                # If FK constraint fails, try without provider_service_id
                if "foreign key constraint" in error_str.lower() and "provider_service_id" in error_str.lower():
                    logging.warning("FK constraint on provider_service_id failed, retrying without it")
                    # Remove provider_service_id and retry
                    for link in service_links:
                        link.pop("provider_service_id", None)
                    supabase.table("booking_services").insert(service_links).execute()
                else:
                    raise
        
        # Create notification for provider about new booking
        created_booking = result.data[0]
        booking_id = created_booking.get("id")
        booking_date = booking.booking_date or "TBD"
        booking_time = booking.booking_time or "TBD"
        
        # Get customer name for notification
        customer_name = "A customer"
        if customer_auth_id:
            try:
                customer_response = supabase.table("users").select("name").eq("auth_id", customer_auth_id).execute()
                if customer_response.data:
                    customer_name = customer_response.data[0].get("name") or "A customer"
            except Exception:
                pass
        
        await create_notification(
            recipient_auth_id=provider_uuid,
            notification_type="booking_created",
            title="New Booking Request",
            message=f"{customer_name} has requested a booking for {booking_date} at {booking_time}",
            actor_auth_id=customer_auth_id,
            metadata={"booking_id": booking_id}
        )
        
        return result.data[0]
    except HTTPException:
        raise
    except Exception as e:
        error_str = str(e)
        # Check for unique constraint violation (double booking)
        if "uniq_bookings_provider_date_time" in error_str or "duplicate key" in error_str.lower():
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Selected time is no longer available. Please choose another slot."
            )
        # Check for foreign key violation - provide helpful message
        if "foreign key constraint" in error_str.lower() and "provider_id" in error_str.lower():
            logging.error(f"Foreign key error in bookings: {error_str}")
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Database schema error: bookings.provider_id foreign key constraint failed. "
                       "Please ensure the bookings table correctly references the users table."
            )
        logging.error(f"Failed to create booking: {error_str}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to create booking: {error_str}"
        )


# ==================== PROVIDER METRICS ENDPOINT ====================

NO_SHOW_STATUSES = ("no_show_pending", "user_no_show", "provider_no_show", "disputed")


@api_router.get("/providers/metrics")
def get_provider_metrics(auth_id: str = Query(..., description="Provider's auth_id (UUID)")):
    """Get booking metrics for a provider dashboard"""
    try:
        if not check_table_exists("bookings"):
            return {
                "pending_count": 0,
                "confirmed_count": 0,
                "completed_count": 0,
                "canceled_count": 0,
                "no_show_count": 0,
                "no_response_count": 0,
                "total_count": 0
            }
        
        # Get all bookings for this provider
        result = supabase.table("bookings").select("status").eq("provider_id", auth_id).execute()
        bookings = result.data or []
        
        # Count by status
        pending_count = sum(1 for b in bookings if b.get("status") == "pending")
        confirmed_count = sum(1 for b in bookings if b.get("status") == "confirmed")
        completed_count = sum(1 for b in bookings if b.get("status") == "completed")
        canceled_count = sum(1 for b in bookings if b.get("status") in ["canceled", "declined"])
        
        return {
            "pending_count": pending_count,
            "confirmed_count": confirmed_count,
            "completed_count": completed_count,
            "canceled_count": canceled_count,
            "no_show_count": sum(1 for b in bookings if b.get("status") in NO_SHOW_STATUSES),
            "no_response_count": sum(1 for b in bookings if b.get("status") == "no_response"),
            "total_count": len(bookings)
        }
    except Exception as e:
        logging.error(f"Failed to fetch provider metrics: {str(e)}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to fetch metrics: {str(e)}"
        )


@api_router.get("/bookings")
async def get_bookings(
    role: Optional[str] = Query(None, description="Filter role: customer or provider"),
    auth_id: Optional[str] = Query(None, description="User's auth_id (UUID)"),
    provider_id: Optional[int] = None,
    customer_id: Optional[int] = None,
    booking_status: Optional[str] = Query(None, alias="status"),
    booking_date: Optional[str] = Query(None, alias="date"),
    date_from: Optional[str] = Query(None, description="Filter from date (YYYY-MM-DD)"),
    date_to: Optional[str] = Query(None, description="Filter to date (YYYY-MM-DD)"),
    authorization: Optional[str] = Header(None),
):
    """Get bookings with optional filters and computed fields (optimized)"""
    try:
        if not check_table_exists("bookings"):
            return []

        # Who is asking? A signed-in caller is always scoped to their own bookings: the identity comes from
        # the token, never from the query string. (The mobile app only sends `role`, which used to mean
        # "no filter" and returned every user's bookings.)
        if authorization and authorization.startswith("Bearer "):
            from consultation_routes import _current_auth_id
            auth_id = _current_auth_id(authorization)
            if not role and not (provider_id or customer_id):
                role = "customer"
        elif not (auth_id or provider_id or customer_id):
            # No identity and no filter: never return the whole table.
            return []

        query = supabase.table("bookings").select("*")
        
        # Role-based filtering using auth_id (UUID)
        if role and auth_id:
            if role == "provider":
                query = query.eq("provider_id", auth_id)
            elif role == "customer":
                query = query.eq("customer_auth_id", auth_id)
        
        # Legacy filters (for backward compatibility)
        if provider_id:
            provider_uuid = await get_provider_auth_id(provider_id)
            if provider_uuid:
                query = query.eq("provider_id", provider_uuid)
        if customer_id:
            query = query.eq("customer_id", customer_id)
        if booking_status:
            query = query.eq("status", booking_status)
        if booking_date:
            query = query.eq("booking_date", booking_date)
        if date_from:
            query = query.gte("booking_date", date_from)
        if date_to:
            query = query.lte("booking_date", date_to)
        
        import asyncio
        result = None
        for _attempt in range(3):
            try:
                result = query.order("booking_date", desc=True).order("booking_time", desc=True).execute()
                break
            except Exception as qe:  # noqa: BLE001
                _m = str(qe).lower()
                _transient = any(t in _m for t in ("errno 11", "temporarily unavailable", "json could not be generated", "bad gateway", "gateway time", "timed out", "connection reset", "remoteprotocolerror"))
                if _attempt == 2 or not _transient:
                    raise
                await asyncio.sleep(0.4 * (_attempt + 1))
        bookings = result.data or []

        # Group sessions booked for me by an organiser show up in my own list too
        linked_by_member: Dict[int, dict] = {}
        if role == "customer" and auth_id and not (provider_id or customer_id):
            try:
                mine = supabase.table("booking_group_members").select("id, name").eq("member_auth_id", auth_id).eq("invite_status", "accepted").execute().data or []
                if mine:
                    mq = supabase.table("bookings").select("*").in_("member_id", [m["id"] for m in mine])
                    if booking_status:
                        mq = mq.eq("status", booking_status)
                    if booking_date:
                        mq = mq.eq("booking_date", booking_date)
                    if date_from:
                        mq = mq.gte("booking_date", date_from)
                    if date_to:
                        mq = mq.lte("booking_date", date_to)
                    have = {b["id"] for b in bookings}
                    for b in mq.execute().data or []:
                        if b["id"] not in have:
                            bookings.append(b)
                            linked_by_member[b["id"]] = b
            except Exception as ge:  # noqa: BLE001
                logging.warning(f"group sessions merge skipped: {ge}")

        if not bookings:
            return []

        # Group labels (title, who it is for)
        group_info: Dict[int, dict] = {}
        member_names: Dict[int, str] = {}
        try:
            gids = list({b["group_id"] for b in bookings if b.get("group_id")})
            if gids:
                for gr in supabase.table("booking_groups").select("id, title, group_type, organiser_auth_id").in_("id", gids).execute().data or []:
                    group_info[gr["id"]] = gr
                for gm in supabase.table("booking_group_members").select("id, name").in_("group_id", gids).execute().data or []:
                    member_names[gm["id"]] = gm.get("name")
        except Exception as ge:  # noqa: BLE001
            logging.warning(f"group labels skipped: {ge}")
        
        # Batch fetch all related data to avoid N+1 queries
        booking_ids = [b["id"] for b in bookings]
        provider_ids = list(set(b.get("provider_id") for b in bookings if b.get("provider_id")))
        customer_ids = list(set(b.get("customer_id") for b in bookings if b.get("customer_id")))
        
        # Batch fetch booking_services
        booking_services_map = {}
        if check_table_exists("booking_services") and booking_ids:
            bs_response = supabase.table("booking_services").select("*").in_("booking_id", booking_ids).execute()
            for bs in bs_response.data or []:
                bid = bs.get("booking_id")
                if bid not in booking_services_map:
                    booking_services_map[bid] = []
                booking_services_map[bid].append(bs)
        
        # Batch fetch service details
        service_ids = list(set(
            bs.get("service_id") 
            for bss in booking_services_map.values() 
            for bs in bss 
            if bs.get("service_id")
        ))
        services_map = {}
        if check_table_exists("services") and service_ids:
            svc_response = supabase.table("services").select("*").in_("id", service_ids).execute()
            for svc in svc_response.data or []:
                services_map[svc["id"]] = svc
        
        # Batch fetch provider names
        provider_names_map = {}
        if provider_ids:
            users_response = supabase.table("users").select("id, name, auth_id").in_("auth_id", provider_ids).execute()
            user_id_to_auth = {}
            for u in users_response.data or []:
                provider_names_map[u.get("auth_id")] = u.get("name") or "Provider"
                user_id_to_auth[u["id"]] = u.get("auth_id")
            
            # Try to get business names from stylists
            if user_id_to_auth:
                stylist_response = supabase.table("stylists").select("user_id, business_name").in_("user_id", list(user_id_to_auth.keys())).execute()
                for s in stylist_response.data or []:
                    if s.get("business_name") and s.get("user_id") in user_id_to_auth:
                        auth_id_for_user = user_id_to_auth[s["user_id"]]
                        provider_names_map[auth_id_for_user] = s["business_name"]
        
        # Batch fetch customer names
        customer_names_map = {}
        if customer_ids:
            cust_response = supabase.table("users").select("id, name").in_("id", customer_ids).execute()
            for c in cust_response.data or []:
                customer_names_map[c["id"]] = c.get("name") or "Customer"
        
        # Gender + area of both sides (batched)
        people_map: Dict[str, dict] = {}
        area_names: Dict[Any, str] = {}
        try:
            auth_ids = list({x for b in bookings for x in (b.get("provider_id"), b.get("customer_auth_id")) if x})
            if auth_ids:
                try:
                    prow = supabase.table("users").select("auth_id, gender, area_id").in_("auth_id", auth_ids).execute().data or []
                except Exception:
                    prow = []
                people_map = {r["auth_id"]: r for r in prow}
                aids = list({r["area_id"] for r in prow if r.get("area_id")})
                if aids:
                    for a in supabase.table("service_areas").select("id, name").in_("id", aids).execute().data or []:
                        area_names[a["id"]] = a["name"]
        except Exception as e:  # noqa: BLE001
            logging.warning(f"bookings people enrichment skipped: {e}")

        # Enrich bookings using pre-fetched data
        enriched_bookings = []
        for booking in bookings:
            enriched = {**booking}
            _p = people_map.get(booking.get("provider_id")) or {}
            _c = people_map.get(booking.get("customer_auth_id")) or {}
            if booking.get("group_id") and booking["group_id"] in group_info:
                gi = group_info[booking["group_id"]]
                enriched["is_group"] = True
                enriched["group_title"] = gi.get("title")
                enriched["group_type"] = gi.get("group_type")
                enriched["group_for_name"] = member_names.get(booking.get("member_id"))
                enriched["group_for_me"] = booking["id"] in linked_by_member
                enriched["group_organiser_auth_id"] = gi.get("organiser_auth_id")
            enriched["provider_gender"] = _p.get("gender")
            enriched["provider_area"] = area_names.get(_p.get("area_id"))
            enriched["customer_gender"] = _c.get("gender")
            enriched["customer_area_name"] = area_names.get(_c.get("area_id")) or booking.get("customer_area")
            
            # Add services
            services = []
            total_amount = 0
            total_duration = 0
            for bs in booking_services_map.get(booking["id"], []):
                service_name = "Service"
                if bs.get("service_id") and bs["service_id"] in services_map:
                    svc = services_map[bs["service_id"]]
                    parsed = parse_service_record(svc)
                    service_name = parsed.get("sub_service_name") or parsed.get("name") or svc.get("name", "Service")
                
                price = bs.get("price") or 0
                duration = bs.get("duration_minutes") or 0
                services.append({
                    "service_id": bs.get("service_id"),
                    "service_name": service_name,
                    "price": price,
                    "duration_minutes": duration
                })
                total_amount += price
                total_duration += duration
            
            enriched["services"] = services
            enriched["total_amount"] = total_amount + float(booking.get("travel_fee") or 0)
            _hide_home_address_until_confirmed(enriched)
            enriched["total_duration"] = total_duration
            enriched["provider_display_name"] = provider_names_map.get(booking.get("provider_id"), "Provider")
            enriched["customer_display_name"] = customer_names_map.get(booking.get("customer_id"), "Customer")
            
            enriched_bookings.append(enriched)
        
        return enriched_bookings
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Failed to fetch bookings: {str(e)}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to fetch bookings: {str(e)}"
        )


async def _enrich_booking(booking: dict, role: Optional[str] = None) -> dict:
    """Enrich a booking with computed fields: services, totals, display names"""
    enriched = {**booking}
    
    # Get booking services
    services = []
    total_amount = 0
    total_duration = 0
    
    if check_table_exists("booking_services"):
        try:
            bs_response = supabase.table("booking_services").select("*").eq(
                "booking_id", booking["id"]
            ).execute()
            
            for bs in bs_response.data or []:
                service_name = "Service"
                # Get service name from services table using service_id
                if bs.get("service_id"):
                    try:
                        svc_response = supabase.table("services").select("*").eq(
                            "id", bs["service_id"]
                        ).execute()
                        if svc_response.data:
                            # Parse service name using the full record
                            parsed = parse_service_record(svc_response.data[0])
                            service_name = parsed.get("sub_service_name") or parsed.get("name") or svc_response.data[0].get("name", "Service")
                    except:
                        pass
                
                price = bs.get("price") or 0
                duration = bs.get("duration_minutes") or 0
                services.append({
                    "service_id": bs.get("service_id"),
                    "service_name": service_name,
                    "price": price,
                    "duration_minutes": duration
                })
                total_amount += price
                total_duration += duration
        except Exception as e:
            logging.warning(f"Could not fetch booking_services: {e}")
    
    enriched["services"] = services
    enriched["total_amount"] = total_amount + float(booking.get("travel_fee") or 0)
    _hide_home_address_until_confirmed(enriched)
    enriched["total_duration"] = total_duration
    
    # Get provider display name (hide email for customers)
    provider_display_name = "Provider"
    if booking.get("provider_id"):
        try:
            # provider_id is UUID (auth_id)
            user_response = supabase.table("users").select("id, name, auth_id").eq(
                "auth_id", booking["provider_id"]
            ).execute()
            if user_response.data:
                user = user_response.data[0]
                provider_display_name = user.get("name") or "Provider"
                
                # Try to get business name from stylists
                stylist_response = supabase.table("stylists").select("business_name").eq(
                    "user_id", user["id"]
                ).execute()
                if stylist_response.data and stylist_response.data[0].get("business_name"):
                    provider_display_name = stylist_response.data[0]["business_name"]
        except:
            pass
    enriched["provider_display_name"] = provider_display_name
    
    # Get customer display name
    customer_display_name = "Customer"
    if booking.get("customer_id"):
        try:
            user_response = supabase.table("users").select("name").eq(
                "id", booking["customer_id"]
            ).execute()
            if user_response.data:
                customer_display_name = user_response.data[0].get("name") or "Customer"
        except:
            pass
    enriched["customer_display_name"] = customer_display_name

    # Phase 4 - Multi-staff: attach staff info if booking has a staff_id
    enriched["staff_id"] = booking.get("staff_id")
    enriched["staff"] = None
    if booking.get("staff_id") and check_table_exists("staff"):
        try:
            try:
                st = supabase.table("staff").select(
                    "id, name, role, photo_url, is_active, gender"
                ).eq("id", booking["staff_id"]).execute()
            except Exception:
                st = supabase.table("staff").select(
                    "id, name, role, photo_url, is_active"
                ).eq("id", booking["staff_id"]).execute()
            if st.data:
                enriched["staff"] = st.data[0]
        except Exception as e:
            logging.warning(f"Could not load staff for booking {booking.get('id')}: {e}")

    # Gender + area of both sides so either person can see who and where
    def _person_extras(**eq):
        try:
            q = supabase.table("users").select("gender, area_id, location_address")
            for k, v in eq.items():
                q = q.eq(k, v)
            row = (q.limit(1).execute().data or [None])[0]
            if not row:
                return {}
            area_name = None
            if row.get("area_id"):
                a = (supabase.table("service_areas").select("name").eq("id", row["area_id"]).limit(1).execute().data or [None])[0]
                area_name = (a or {}).get("name")
            return {"gender": row.get("gender"), "area": area_name, "address": row.get("location_address")}
        except Exception:  # noqa: BLE001
            return {}
    prov_x = _person_extras(auth_id=booking.get("provider_id")) if booking.get("provider_id") else {}
    cust_x = _person_extras(auth_id=booking.get("customer_auth_id")) if booking.get("customer_auth_id") else {}
    enriched["provider_gender"] = prov_x.get("gender")
    enriched["provider_area"] = prov_x.get("area")
    enriched["customer_gender"] = cust_x.get("gender")
    enriched["customer_area_name"] = cust_x.get("area") or booking.get("customer_area")
    enriched["staff_gender"] = (enriched.get("staff") or {}).get("gender")

    return enriched


@api_router.get("/bookings/{booking_id}")
async def get_booking(booking_id: int, request: Request, role: Optional[str] = Query(None),
                      authorization: Optional[str] = Header(None)):
    """Get a specific booking by ID with full details (only the customer, the provider/stylist, or an admin)"""
    try:
        is_admin = False
        try:
            from auth_guard import _is_admin
            is_admin = _is_admin({k.lower(): v for k, v in request.scope.get("headers", [])})
        except Exception:  # noqa: BLE001
            is_admin = False
        caller = None
        if not is_admin:
            from consultation_routes import _current_auth_id
            caller = _current_auth_id(authorization)  # 401 when not signed in

        if not check_table_exists("bookings"):
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="bookings table does not exist"
            )
        
        result = supabase.table("bookings").select("*").eq("id", booking_id).execute()
        
        if not result.data:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Booking not found"
            )
        
        booking = result.data[0]
        if not is_admin and caller not in (booking.get("customer_auth_id"), booking.get("provider_id"), booking.get("stylist_auth_id")):
            # A group member the organiser booked this for may open it (view only)
            linked_member = False
            if booking.get("member_id"):
                try:
                    m = supabase.table("booking_group_members").select("member_auth_id, invite_status").eq("id", booking["member_id"]).limit(1).execute().data or []
                    linked_member = bool(m) and m[0].get("member_auth_id") == caller and m[0].get("invite_status") == "accepted"
                except Exception:  # noqa: BLE001
                    linked_member = False
            if not linked_member:
                # same answer as a missing booking, so ids can't be probed
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Booking not found")
        enriched = await _enrich_booking(booking, role)
        if booking.get("group_id"):
            try:
                gi = (supabase.table("booking_groups").select("title, group_type").eq("id", booking["group_id"]).limit(1).execute().data or [{}])[0]
                gm = (supabase.table("booking_group_members").select("name").eq("id", booking.get("member_id")).limit(1).execute().data or [{}])[0] if booking.get("member_id") else {}
                enriched["is_group"] = True
                enriched["group_title"] = gi.get("title")
                enriched["group_type"] = gi.get("group_type")
                enriched["group_for_name"] = gm.get("name")
                enriched["group_for_me"] = caller is not None and caller != booking.get("customer_auth_id") and caller != booking.get("provider_id")
            except Exception:  # noqa: BLE001
                pass
        return enriched
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to fetch booking: {str(e)}"
        )


class BookingStatusUpdate(BaseModel):
    status: str
    role: str  # "customer" or "provider"
    auth_id: str  # To verify the requester


@api_router.put("/bookings/{booking_id}")
async def update_booking(
    booking_id: int, 
    new_status: str = Query(..., alias="status"),
    role: Optional[str] = Query(None),
    auth_id: Optional[str] = Query(None)
):
    """Update booking status with validation rules"""
    try:
        valid_statuses = ["pending_payment", "pending", "confirmed", "completed", "canceled", "declined"]
        # Support both 'cancelled' and 'canceled' spellings
        if new_status == "cancelled":
            new_status = "canceled"
        
        if new_status not in valid_statuses:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Invalid status. Must be one of: {', '.join(valid_statuses)}"
            )
        
        # Get current booking
        current = supabase.table("bookings").select("*").eq("id", booking_id).execute()
        if not current.data:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Booking not found"
            )
        
        booking = current.data[0]
        current_status = booking.get("status", "pending")
        
        # Who is acting is required (auth_id is verified against the login by the auth guard)
        if not role or not auth_id:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="role and auth_id are required")

        # Validate transition based on role
        if role and auth_id:
            is_provider = (role == "provider" and booking.get("provider_id") == auth_id)
            is_customer = (role == "customer" and booking.get("customer_auth_id") == auth_id)
            
            # Fallback: check by customer_id (integer) for legacy bookings
            if role == "customer" and not is_customer:
                user_response = supabase.table("users").select("id").eq("auth_id", auth_id).execute()
                if user_response.data:
                    is_customer = (booking.get("customer_id") == user_response.data[0]["id"])
            
            # Provider transition rules
            if is_provider:
                allowed_transitions = {
                    "pending": ["confirmed", "declined", "canceled"],
                    "confirmed": ["completed", "canceled"],
                    "completed": [],
                    "canceled": [],
                    "declined": []
                }
                if new_status not in allowed_transitions.get(current_status, []):
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail=f"Provider cannot change status from '{current_status}' to '{new_status}'"
                    )
            
            # Customer transition rules
            elif is_customer:
                allowed_transitions = {
                    "pending": ["canceled"],
                    "confirmed": ["canceled"],  # Allow cancel if confirmed (simplified rule)
                    "completed": [],
                    "canceled": [],
                    "declined": []
                }
                if new_status not in allowed_transitions.get(current_status, []):
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail=f"Customer cannot change status from '{current_status}' to '{new_status}'"
                    )
            else:
                # Not authorized for this booking
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Not authorized to update this booking"
                )
        
        # --- Lifecycle rules (phase 39) -------------------------------------------------
        late_cancel = False
        if new_status == "canceled" and role == "customer" and current_status == "confirmed":
            policy = booking_lifecycle.cancel_policy(booking)
            if policy["state"] == "closed":
                raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=policy["message"])
            late_cancel = policy["state"] == "late"

        if new_status == "completed" and role == "provider" and current_status == "confirmed":
            # Provider says the session is done. Payment is released when the customer confirms
            # (or automatically after the auto-complete window), not instantly.
            start_dt = booking_lifecycle.appointment_start(booking)
            if start_dt and booking_lifecycle._now_lagos() < start_dt + timedelta(minutes=15):
                raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST,
                                    detail="You can mark this session completed 15 minutes after the appointment start time.")
            try:
                supabase.table("bookings").update({
                    "provider_confirmed_at": datetime.utcnow().isoformat()
                }).eq("id", booking_id).execute()
            except Exception as ce:
                logging.warning(f"provider_confirmed_at not saved (run phase39): {ce}")
            confirmer_id = _confirmer_of(booking)
            confirmer_name = None
            if confirmer_id:
                try:
                    confirmer_name = (supabase.table("users").select("name").eq("auth_id", confirmer_id).limit(1).execute().data or [{}])[0].get("name")
                except Exception:  # noqa: BLE001
                    confirmer_name = None
            if confirmer_id:
                await create_notification(
                    recipient_auth_id=confirmer_id,
                    notification_type="booking_completion_prompt",
                    title="Your provider marked the service completed",
                    message=(f"Please confirm that your service on {booking.get('booking_date')} was completed. "
                             f"Tap Yes to release payment to the provider, or No if it did not happen. "
                             f"If you don't respond, it completes automatically {booking_lifecycle.AUTO_COMPLETE_HOURS:g} hours after the session ends."),
                    actor_auth_id=booking.get("provider_id"),
                    metadata={"booking_id": booking_id},
                )
            current_row = supabase.table("bookings").select("*").eq("id", booking_id).execute().data[0]
            out = await _enrich_booking(current_row, role)
            out["awaiting_customer_confirmation"] = True
            out["confirmer_name"] = confirmer_name
            return out

        # Update the booking
        result = supabase.table("bookings").update({"status": new_status}).eq("id", booking_id).execute()
        
        if not result.data:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Booking not found"
            )

        settlement = None
        if new_status == "canceled" and role in ("customer", "provider"):
            try:
                supabase.table("bookings").update({"canceled_by": role}).eq("id", booking_id).execute()
            except Exception:
                pass
        if late_cancel:
            try:
                settlement = await _settle_late_cancel(booking, booking_lifecycle.LATE_CANCEL_PENALTY_PCT)
            except Exception as se:
                logging.error(f"late-cancel settlement failed for booking {booking_id}: {se}")
                settlement = None
        
        # Handle escrow release/refund based on status change
        if new_status == "completed" and current_status in ["pending", "confirmed"]:
            # Release escrow to provider
            provider_id = booking.get("provider_id")
            customer_auth_id = booking.get("customer_auth_id")
            if provider_id and customer_auth_id:
                await _release_escrow_to_provider(booking_id, provider_id, customer_auth_id)
        
        elif new_status in ["canceled", "declined"] and current_status in ["pending", "confirmed", "pending_payment"] and not late_cancel:
            # Refund escrow to customer
            customer_auth_id = booking.get("customer_auth_id")
            if customer_auth_id:
                # Check if there's escrow to refund by:
                # 1. payment_status == "paid" OR
                # 2. There's a payment record for this booking OR
                # 3. Customer has escrow balance (fallback)
                should_refund = False
                payment_status = booking.get("payment_status")
                
                if payment_status == "paid":
                    should_refund = True
                elif check_table_exists("payments"):
                    # Check for successful payment record for this booking
                    payment_check = supabase.table("payments").select("id").eq(
                        "booking_id", booking_id
                    ).eq("status", "success").execute()
                    if payment_check.data:
                        should_refund = True
                
                # Final fallback: check if customer actually has escrow balance
                if not should_refund:
                    try:
                        wallet_check = supabase.table("wallets").select("escrow_balance").eq(
                            "user_auth_id", customer_auth_id
                        ).execute()
                        if wallet_check.data and float(wallet_check.data[0].get("escrow_balance", 0) or 0) > 0:
                            should_refund = True
                            logging.info(f"Booking {booking_id}: Refunding based on escrow balance presence")
                    except Exception as e:
                        logging.warning(f"Could not check escrow balance: {e}")
                
                if should_refund:
                    await _refund_escrow_to_customer(booking_id, customer_auth_id)
                else:
                    logging.info(f"Booking {booking_id}: No escrow to refund (no payment record found)")
        
        # Create notifications based on status change
        provider_id = booking.get("provider_id")
        customer_auth_id = booking.get("customer_auth_id")
        booking_date = booking.get("booking_date", "")
        booking_time = booking.get("booking_time", "")
        
        # Get names for notifications
        provider_name = "The stylist"
        customer_name = "The customer"
        try:
            if provider_id:
                provider_resp = supabase.table("users").select("name").eq("auth_id", provider_id).execute()
                if provider_resp.data:
                    provider_name = provider_resp.data[0].get("name") or "The stylist"
            if customer_auth_id:
                customer_resp = supabase.table("users").select("name").eq("auth_id", customer_auth_id).execute()
                if customer_resp.data:
                    customer_name = customer_resp.data[0].get("name") or "The customer"
        except Exception:
            pass
        
        # Send appropriate notification based on new status
        if new_status == "confirmed" and customer_auth_id:
            await create_notification(
                recipient_auth_id=customer_auth_id,
                notification_type="booking_confirmed",
                title="Booking Confirmed",
                message=f"{provider_name} has confirmed your booking for {booking_date} at {booking_time}",
                actor_auth_id=provider_id,
                metadata={"booking_id": booking_id}
            )
        elif new_status == "declined" and customer_auth_id:
            await create_notification(
                recipient_auth_id=customer_auth_id,
                notification_type="booking_declined",
                title="Booking Declined",
                message=f"{provider_name} has declined your booking request",
                actor_auth_id=provider_id,
                metadata={"booking_id": booking_id}
            )
        elif new_status == "canceled":
            # Determine who canceled and notify the other party
            if role == "customer" and provider_id:
                if late_cancel and settlement and settlement.get("penalty"):
                    p_msg = (f"{customer_name} cancelled the booking for {booking_date} inside the "
                             f"{booking_lifecycle.CANCEL_CUTOFF_MIN}-minute window. A late-cancellation fee of "
                             f"N{settlement['penalty']:,.2f} has been paid to your wallet (platform fee, if any, deducted).")
                    c_msg = (f"You cancelled within {booking_lifecycle.CANCEL_CUTOFF_MIN} minutes of your appointment. "
                             f"A {booking_lifecycle.LATE_CANCEL_PENALTY_PCT:g}% late-cancellation fee (N{settlement['penalty']:,.2f}) was paid to the provider "
                             f"for the time they reserved. N{settlement['refund']:,.2f} was refunded to your wallet.")
                else:
                    p_msg = f"{customer_name} has canceled the booking for {booking_date}. The customer cancelled in time, so no fee applies."
                    c_msg = "Your booking was cancelled and any payment was refunded in full. No fee applies."
                await create_notification(
                    recipient_auth_id=provider_id,
                    notification_type="booking_canceled",
                    title="Booking Canceled" + (" (late, fee paid)" if late_cancel and settlement and settlement.get("penalty") else ""),
                    message=p_msg,
                    actor_auth_id=customer_auth_id,
                    metadata={"booking_id": booking_id}
                )
                if customer_auth_id:
                    await create_notification(
                        recipient_auth_id=customer_auth_id,
                        notification_type="booking_canceled",
                        title="Booking cancelled" + (" (late-cancellation fee)" if late_cancel and settlement and settlement.get("penalty") else ""),
                        message=c_msg,
                        metadata={"booking_id": booking_id}
                    )
            elif role == "provider" and customer_auth_id:
                await create_notification(
                    recipient_auth_id=customer_auth_id,
                    notification_type="booking_canceled",
                    title="Booking Canceled",
                    message=f"{provider_name} has canceled your booking for {booking_date}. You have been refunded in full and no fee applies to you.",
                    actor_auth_id=provider_id,
                    metadata={"booking_id": booking_id}
                )
        elif new_status == "completed" and customer_auth_id:
            await booking_lifecycle.notify_completed(create_notification, booking, auto=False)
        
        # Return enriched booking
        enriched = await _enrich_booking(result.data[0], role)
        if settlement:
            enriched["settlement"] = settlement
        return enriched
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to update booking: {str(e)}"
        )


# ====================================================================
# NO-SHOW HYBRID FLOW
# - Additive endpoints, no existing routes modified.
# - Uses existing escrow helpers; never touches wallet logic directly.
# ====================================================================

# ====================================================================
# BOOKING LIFECYCLE ENDPOINTS (phase 39)
# ====================================================================

def _lifecycle_booking_or_404(booking_id: int) -> dict:
    r = supabase.table("bookings").select("*").eq("id", booking_id).execute()
    if not r.data:
        raise HTTPException(status_code=404, detail="Booking not found")
    return r.data[0]


@api_router.get("/bookings/{booking_id}/cancel-policy")
async def booking_cancel_policy(booking_id: int, auth_id: str = Query(...)):
    """What happens if the customer cancels right now (free / late fee / closed), with the amounts."""
    booking = _lifecycle_booking_or_404(booking_id)
    if auth_id not in (booking.get("customer_auth_id"), booking.get("provider_id")):
        raise HTTPException(status_code=403, detail="Not authorized")
    policy = booking_lifecycle.cancel_policy(booking)
    amount = _booking_amount(booking) if _booking_is_paid(booking) else 0.0
    penalty = round(amount * policy["penalty_percentage"] / 100.0, 2) if policy["state"] == "late" else 0.0
    return {**policy, "amount": amount, "penalty_amount": penalty, "refund_amount": round(amount - penalty, 2)}


class DismissPromptBody(BaseModel):
    auth_id: str
    booking_id: int


@api_router.post("/booking-actions/dismiss-review")
async def dismiss_review_prompt(body: DismissPromptBody):
    """Remember that the customer closed (or submitted) the review popup so it never shows again for this booking."""
    booking = _lifecycle_booking_or_404(body.booking_id)
    if _confirmer_of(booking) != body.auth_id:
        raise HTTPException(status_code=403, detail="Not authorized")
    try:
        supabase.table("bookings").update({"review_prompt_dismissed_at": datetime.utcnow().isoformat()}).eq("id", body.booking_id).execute()
    except Exception as e:
        logging.warning(f"review_prompt_dismissed_at not saved (run phase40): {e}")
    return {"ok": True}


class CustomerConfirmBody(BaseModel):
    auth_id: str
    completed: bool
    reason: Optional[str] = None


@api_router.post("/bookings/{booking_id}/customer-confirm")
async def customer_confirm_completion(booking_id: int, body: CustomerConfirmBody):
    """Customer answers 'Was your service completed?'. Yes -> completed + escrow released. No -> no-show options."""
    booking = _lifecycle_booking_or_404(booking_id)
    cust, prov = booking.get("customer_auth_id"), booking.get("provider_id")
    if body.auth_id != _confirmer_of(booking):
        raise HTTPException(status_code=403, detail="Only the person this session was booked for can confirm it")
    if booking.get("status") != "confirmed":
        raise HTTPException(status_code=400, detail=f"This booking is '{booking.get('status')}' and can no longer be confirmed.")
    start = booking_lifecycle.appointment_start(booking)
    if start and booking_lifecycle._now_lagos() < start:
        raise HTTPException(status_code=400, detail="The appointment has not started yet.")
    when = f"{booking.get('booking_date')} at {str(booking.get('booking_time'))[:5]}"
    if body.completed:
        upd = supabase.table("bookings").update({"status": "completed", "completed_by": "customer"}).eq("id", booking_id).eq("status", "confirmed").execute()
        if not upd.data:
            raise HTTPException(status_code=409, detail="Booking was already updated.")
        try:
            supabase.table("bookings").update({"customer_confirmed_at": datetime.utcnow().isoformat()}).eq("id", booking_id).execute()
        except Exception:
            pass
        if prov and cust:
            await _release_escrow_to_provider(booking_id, prov, cust)
        await booking_lifecycle.notify_completed(create_notification, booking, auto=False, supabase=supabase)
        return {"status": "completed", "message": "Thanks! Payment was released to your provider."}
    # No
    try:
        supabase.table("bookings").update({
            "customer_disputed_completion_at": datetime.utcnow().isoformat()
        }).eq("id", booking_id).execute()
    except Exception as e:
        logging.warning(f"customer_disputed_completion_at not saved (run phase39): {e}")
    reason = (body.reason or "").strip()[:300]
    await create_notification(
        recipient_auth_id=prov, notification_type="booking_completion_disputed",
        title="Customer says the service did not happen",
        message=(f"For the booking on {when}, the customer answered No to 'Was your service completed?'"
                 + (f" Reason: {reason}." if reason else "")
                 + " Payment is on hold. If the customer did not show up, file a no-show on the booking. Otherwise contact support."),
        metadata={"booking_id": booking_id})
    await create_notification(
        recipient_auth_id=cust, notification_type="booking_completion_disputed",
        title="Payment on hold",
        message=(f"You said the service on {when} did not happen. Your payment stays on hold and will NOT be auto-released. "
                 f"File a no-show on the booking so it can be resolved. If the provider disputes it, our team reviews it."),
        metadata={"booking_id": booking_id})
    return {"status": "confirmed", "disputed": True,
            "message": "Payment is on hold. File a no-show on this booking to get a refund, or contact support."}


def _confirmer_of(booking: Dict[str, Any]) -> Optional[str]:
    return booking_lifecycle.confirmer_of(supabase, booking)


class RemindBody(BaseModel):
    auth_id: str


@api_router.post("/bookings/{booking_id}/remind-confirmation")
async def remind_confirmation(booking_id: int, body: RemindBody):
    """Provider nudges the person who must confirm a session they already marked completed (once per 6 hours)."""
    booking = _lifecycle_booking_or_404(booking_id)
    if booking.get("provider_id") != body.auth_id:
        raise HTTPException(status_code=403, detail="Only the provider can send this reminder")
    if booking.get("status") != "confirmed" or not booking.get("provider_confirmed_at"):
        raise HTTPException(status_code=400, detail="There is nothing to remind about for this booking")
    last = booking_lifecycle.parse_ts(booking.get("completion_reminded_at"))
    if last and datetime.now(timezone.utc) - last < timedelta(hours=6):
        raise HTTPException(status_code=429, detail="You already sent a reminder recently. Please wait a few hours before sending another.")
    target = _confirmer_of(booking)
    if not target:
        raise HTTPException(status_code=400, detail="No one to remind for this booking")
    await create_notification(
        recipient_auth_id=target, notification_type="booking_completion_prompt",
        title="Please confirm your completed service",
        message=f"Your provider is waiting for you to confirm the service on {booking.get('booking_date')}. Tap Yes to release payment, or No if it did not happen.",
        actor_auth_id=booking.get("provider_id"), metadata={"booking_id": booking_id})
    try:
        supabase.table("bookings").update({"completion_reminded_at": datetime.utcnow().isoformat()}).eq("id", booking_id).execute()
    except Exception as e:  # noqa: BLE001
        logging.warning(f"completion_reminded_at not saved (run phase63): {e}")
    return {"ok": True}


@api_router.get("/booking-actions/pending")
async def booking_pending_actions(auth_id: str = Query(...), role: str = Query("customer")):
    """Everything this user should be prompted about right now (popup source for web and mobile)."""
    items: list = []
    is_provider = role == "provider"
    try:
        q = supabase.table("bookings").select("*")
        q = q.eq("provider_id", auth_id) if is_provider else q.eq("customer_auth_id", auth_id)
        rows = q.in_("status", ["confirmed", "completed"]).order("booking_date", desc=True).limit(60).execute().data or []
        if not is_provider:
            # Group sessions: the person the session is for answers, not the organiser who paid
            my_seats = supabase.table("booking_group_members").select("id").eq("member_auth_id", auth_id).eq("invite_status", "accepted").execute().data or []
            if my_seats:
                have = {r["id"] for r in rows}
                for r in supabase.table("bookings").select("*").in_("member_id", [m["id"] for m in my_seats]).in_("status", ["confirmed", "completed"]).limit(60).execute().data or []:
                    if r["id"] not in have:
                        rows.append(r)
            rows = [r for r in rows if _confirmer_of(r) == auth_id]
    except Exception as e:
        logging.warning(f"pending actions fetch failed: {e}")
        return {"items": []}
    now = booking_lifecycle._now_lagos()
    cutoff = now - timedelta(days=3)
    review_item_added = False
    # Names so each pop-up says WHO the booking is with (the provider for a customer, the customer for a provider)
    other_ids = list({(b.get("customer_auth_id") if is_provider else b.get("provider_id")) for b in rows if (b.get("customer_auth_id") if is_provider else b.get("provider_id"))})
    other_names: Dict[str, str] = {}
    if other_ids:
        try:
            urows = supabase.table("users").select("id, auth_id, name").in_("auth_id", other_ids).execute().data or []
            for u in urows:
                other_names[u["auth_id"]] = u.get("name") or ""
            if not is_provider and urows:
                by_uid = {u["id"]: u["auth_id"] for u in urows}
                for st in supabase.table("stylists").select("user_id, business_name").in_("user_id", list(by_uid)).execute().data or []:
                    if (st.get("business_name") or "").strip() and by_uid.get(st["user_id"]):
                        other_names[by_uid[st["user_id"]]] = st["business_name"].strip()
        except Exception as ne:  # noqa: BLE001
            logging.warning(f"pending actions names failed: {ne}")
    seat_names: Dict[int, str] = {}
    try:
        mids = list({b["member_id"] for b in rows if b.get("member_id")})
        if mids:
            for m in supabase.table("booking_group_members").select("id, name").in_("id", mids).execute().data or []:
                seat_names[m["id"]] = m.get("name") or ""
    except Exception:  # noqa: BLE001
        seat_names = {}
    kinds: Dict[Any, str] = {}
    try:
        from creator_routes import booking_kinds
        kinds = booking_kinds(supabase, [b["id"] for b in rows])
    except Exception as ke:  # noqa: BLE001
        logging.warning(f"pending actions kinds failed: {ke}")
    for b in rows:
        try:
            kind = kinds.get(b["id"], "other")
            if kind == "project":
                # Creator deliverable packages have no appointment time, so no "did they show up" prompts.
                # Instead: provider is asked to submit the finished work; client is asked to review it.
                if b.get("status") != "confirmed":
                    continue
                dl = supabase.table("booking_deliverables").select("id, status, created_at").eq("booking_id", b["id"]).order("id").execute().data or []
                latest = dl[-1] if dl else None
                who = other_names.get(b.get("customer_auth_id") if is_provider else b.get("provider_id")) or ("your client" if is_provider else "your creator")
                pbase = {"booking_id": b["id"], "when": str(b.get("booking_date") or ""), "provider_id": b.get("provider_id"), "with_name": who, "for_name": None}
                if is_provider:
                    if latest and latest.get("status") == "submitted":
                        age = booking_lifecycle.parse_ts(latest.get("created_at"))
                        if age and datetime.now(timezone.utc) - age >= timedelta(hours=24):
                            items.append({**pbase, "type": "project_waiting",
                                          "title": f"Has {who} viewed your submitted project?",
                                          "message": f"You submitted the finished work to {who}. They have not reviewed it yet. Payment is released when they approve it.",
                                          "reason": "You can open the project to check its status or add a note."})
                    elif not latest or latest.get("status") == "revision_requested":
                        due = (b.get("booking_date") or "")[:10]
                        if due and due <= now.strftime("%Y-%m-%d"):
                            items.append({**pbase, "type": "project_submit",
                                          "title": f"Have you finished the work for {who}?",
                                          "message": f"The project for {who} was due on {due}. Submit the finished work (a link to the files) so they can review it and release payment.",
                                          "reason": "Clients approve or request a revision after you submit. Payment is released on approval."})
                elif latest and latest.get("status") == "submitted":
                    items.append({**pbase, "type": "project_review",
                                  "title": f"{who} has submitted your project",
                                  "message": f"Your finished work from {who} is ready. Please review it: approve to release payment, or request a revision.",
                                  "reason": "Approving releases payment to the creator."})
                continue
            start = booking_lifecycle.appointment_start(b)
            if not start:
                continue
            when = f"{b.get('booking_date')} at {str(b.get('booking_time'))[:5]}"
            who = other_names.get(b.get("customer_auth_id") if is_provider else b.get("provider_id")) or ("the customer" if is_provider else "your provider")
            for_name = seat_names.get(b.get("member_id")) if (not is_provider and b.get("customer_auth_id") == auth_id and b.get("member_id")) else None
            if for_name:
                when = f"{when} (for {for_name})"
            base = {"booking_id": b["id"], "when": when, "provider_id": b.get("provider_id"), "with_name": who, "for_name": for_name}
            if b.get("status") == "confirmed":
                end = booking_lifecycle.session_end(supabase, b)
                if not end or now < end:
                    continue
                if b.get("no_show_reported_at"):
                    continue
                hrs = booking_lifecycle.AUTO_COMPLETE_HOURS
                if b.get("customer_disputed_completion_at"):
                    items.append({**base, "type": "file_no_show",
                                  "title": "Service disputed: file a no-show?",
                                  "message": ("You said this service did not happen. Payment is on hold. File a no-show to resolve it and get a refund."
                                              if not is_provider else
                                              "The customer says this service did not happen. Payment is on hold. If the customer did not show up, file a no-show."),
                                  "reason": "No-show reports are reviewed. False reports can lead to account penalties."})
                elif not is_provider:
                    items.append({**base, "type": "customer_confirm",
                                  "title": f"Was your service with {who} completed?",
                                  "message": f"Your booking with {who} on {when} has ended. Confirm to release payment to {who}.",
                                  "reason": f"If you don't answer within {hrs:g} hours of the session ending, it completes automatically and the provider is paid. Choose No if the service did not happen."})
                elif not b.get("provider_confirmed_at"):
                    items.append({**base, "type": "provider_mark",
                                  "title": (f"Mark your coverage for {who}" if kind == "event" else f"Mark your session with {who}"),
                                  "message": (f"The event coverage for {who} on {when} has ended. Did you complete the coverage, or did the client not show up?" if kind == "event"
                                              else f"The session with {who} on {when} has ended. Was it completed, or did the customer not show up?"),
                                  "reason": f"Payment is released after the customer confirms, or automatically {hrs:g} hours after the session ends. A no-show report gives the customer a chance to dispute."})
            elif b.get("status") == "completed" and not is_provider and start > cutoff and not b.get("review_prompt_dismissed_at") and not review_item_added:
                if check_table_exists("reviews"):
                    rv = supabase.table("reviews").select("id").eq("booking_id", b["id"]).limit(1).execute()
                    if rv.data:
                        continue
                items.append({**base, "type": "review", "title": f"How was your service with {who}?",
                              "message": f"Your booking with {who} is complete. Please rate {who}.",
                              "reason": "Reviews help other customers choose and reward good providers."})
                review_item_added = True
        except Exception as e:
            logging.warning(f"pending action skip {b.get('id')}: {e}")
    return {"items": items[:5]}


class NoShowReportBody(BaseModel):
    auth_id: str
    reason: Optional[str] = None


class NoShowResponseBody(BaseModel):
    auth_id: str
    reason: Optional[str] = None


def _booking_role_of(booking: Dict[str, Any], auth_id: str) -> Optional[str]:
    """Return 'customer' / 'provider' / None based on the auth_id's role on this booking."""
    if not auth_id:
        return None
    if booking.get("provider_id") == auth_id:
        return ROLE_PROVIDER
    if booking.get("customer_auth_id") == auth_id or _confirmer_of(booking) == auth_id:
        return ROLE_CUSTOMER
    return None


@api_router.post("/bookings/{booking_id}/no-show/report")
async def report_no_show(booking_id: int, body: NoShowReportBody):
    """
    Either party reports the other party as a no-show.
    Booking moves to status='no_show_pending' with a grace deadline.
    Opposite party is notified.
    """
    try:
        resp = supabase.table("bookings").select("*").eq("id", booking_id).limit(1).execute()
        if not resp.data:
            raise HTTPException(status_code=404, detail="Booking not found")
        booking = resp.data[0]

        reporter_role = _booking_role_of(booking, body.auth_id)
        if reporter_role not in (ROLE_CUSTOMER, ROLE_PROVIDER):
            raise HTTPException(status_code=403, detail="You are not a participant in this booking")

        current_status = (booking.get("status") or "").lower()
        if current_status not in ELIGIBLE_REPORT_STATUSES:
            raise HTTPException(
                status_code=400,
                detail=f"Cannot report no-show for a booking with status '{current_status}'"
            )

        now_iso = datetime.now(timezone.utc).isoformat()
        deadline_iso = compute_deadline().isoformat()

        update_data = {
            "status": STATUS_NO_SHOW_PENDING,
            "no_show_reported_by": body.auth_id,
            "no_show_reporter_role": reporter_role,
            "no_show_reported_at": now_iso,
            "no_show_reason": (body.reason or "")[:500] or None,
            "no_show_deadline": deadline_iso,
            "dispute_opened": False,
        }

        try:
            upd = (
                supabase.table("bookings")
                .update(update_data)
                .eq("id", booking_id)
                .in_("status", list(ELIGIBLE_REPORT_STATUSES))
                .execute()
            )
        except Exception as schema_err:
            logging.warning(f"[no_show] update failed (schema?): {schema_err}")
            raise HTTPException(
                status_code=503,
                detail="No-show columns missing on bookings table. Apply phase_no_show.sql migration."
            )

        if not upd.data:
            raise HTTPException(
                status_code=409,
                detail="Booking status changed; please refresh and try again"
            )

        provider_auth_id = booking.get("provider_id")
        customer_auth_id = booking.get("customer_auth_id")
        opposite_auth_id = provider_auth_id if reporter_role == ROLE_CUSTOMER else customer_auth_id

        grace = grace_period_minutes()
        meta = {
            "booking_id": booking_id,
            "reporter_role": reporter_role,
            "deadline": deadline_iso,
            "grace_minutes": grace,
        }

        if opposite_auth_id:
            if reporter_role == ROLE_PROVIDER:
                await create_notification(
                    recipient_auth_id=opposite_auth_id,
                    notification_type="no_show_reported",
                    title="Provider reported you as no-show",
                    message=(
                        f"Your provider reports that you did not show up. "
                        f"You have {grace} minutes to confirm or dispute, otherwise "
                        f"the booking will be finalized as a no-show."
                    ),
                    actor_auth_id=body.auth_id,
                    metadata={**meta, "role": "customer"},
                )
            else:
                await create_notification(
                    recipient_auth_id=opposite_auth_id,
                    notification_type="no_show_reported",
                    title="Customer reported you as no-show",
                    message=(
                        f"Your customer reports that you did not show up. "
                        f"You have {grace} minutes to confirm or dispute, otherwise "
                        f"the booking will be finalized as a no-show."
                    ),
                    actor_auth_id=body.auth_id,
                    metadata={**meta, "role": "provider"},
                )

        await create_notification(
            recipient_auth_id=body.auth_id,
            notification_type="no_show_reported",
            title="No-show report submitted",
            message=(
                f"We've notified the other party. If they don't respond within "
                f"{grace} minutes, the booking will be finalized automatically."
            ),
            metadata={**meta, "role": reporter_role, "self_report": True},
        )

        return {
            "success": True,
            "booking_id": booking_id,
            "status": STATUS_NO_SHOW_PENDING,
            "no_show_deadline": deadline_iso,
            "grace_minutes": grace,
            "reporter_role": reporter_role,
        }

    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"[no_show] report failed: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to report no-show: {str(e)}")


@api_router.post("/bookings/{booking_id}/no-show/confirm")
async def confirm_no_show(booking_id: int, body: NoShowResponseBody):
    """Opposite party confirms the no-show. Booking is finalized immediately."""
    try:
        resp = supabase.table("bookings").select("*").eq("id", booking_id).limit(1).execute()
        if not resp.data:
            raise HTTPException(status_code=404, detail="Booking not found")
        booking = resp.data[0]

        if (booking.get("status") or "").lower() != STATUS_NO_SHOW_PENDING:
            raise HTTPException(status_code=400, detail="Booking is not awaiting a no-show response")

        actor_role = _booking_role_of(booking, body.auth_id)
        if actor_role not in (ROLE_CUSTOMER, ROLE_PROVIDER):
            raise HTTPException(status_code=403, detail="You are not a participant in this booking")

        reporter_role = (booking.get("no_show_reporter_role") or "").lower()
        if actor_role == reporter_role:
            raise HTTPException(status_code=403, detail="Only the opposite party can confirm or dispute")

        if reporter_role == ROLE_PROVIDER:
            final_status = STATUS_USER_NO_SHOW
            escrow = "release_to_provider"
        else:
            final_status = STATUS_PROVIDER_NO_SHOW
            escrow = "refund_to_customer"

        upd = (
            supabase.table("bookings")
            .update({"status": final_status})
            .eq("id", booking_id)
            .eq("status", STATUS_NO_SHOW_PENDING)
            .execute()
        )
        if not upd.data:
            raise HTTPException(status_code=409, detail="Booking already finalized")

        provider_auth_id = booking.get("provider_id")
        customer_auth_id = booking.get("customer_auth_id")

        try:
            if escrow == "release_to_provider" and provider_auth_id and customer_auth_id:
                await _release_escrow_to_provider(booking_id, provider_auth_id, customer_auth_id)
            elif escrow == "refund_to_customer" and customer_auth_id:
                await _refund_escrow_to_customer(booking_id, customer_auth_id)
        except Exception as e:
            logging.warning(f"[no_show] confirm: escrow action failed for booking {booking_id}: {e}")

        meta = {"booking_id": booking_id, "outcome": final_status}
        if customer_auth_id:
            msg_cust = (
                "You were confirmed as a no-show. The booking is now closed."
                if final_status == STATUS_USER_NO_SHOW
                else "Your provider's no-show has been confirmed. Refund processed."
            )
            await create_notification(
                recipient_auth_id=customer_auth_id,
                notification_type="no_show_finalized",
                title="Booking closed",
                message=msg_cust,
                metadata={**meta, "role": "customer"},
            )
        if provider_auth_id:
            msg_prov = (
                "Your customer's no-show was confirmed. Payment released."
                if final_status == STATUS_USER_NO_SHOW
                else "Your no-show has been confirmed. Booking is now closed."
            )
            await create_notification(
                recipient_auth_id=provider_auth_id,
                notification_type="no_show_finalized",
                title="Booking closed",
                message=msg_prov,
                metadata={**meta, "role": "provider"},
            )

        return {"success": True, "booking_id": booking_id, "status": final_status}

    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"[no_show] confirm failed: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to confirm no-show: {str(e)}")


@api_router.post("/bookings/{booking_id}/no-show/dispute")
async def dispute_no_show(booking_id: int, body: NoShowResponseBody):
    """Opposite party disputes the no-show. Auto-finalization stops; admin review required."""
    try:
        resp = supabase.table("bookings").select("*").eq("id", booking_id).limit(1).execute()
        if not resp.data:
            raise HTTPException(status_code=404, detail="Booking not found")
        booking = resp.data[0]

        if (booking.get("status") or "").lower() != STATUS_NO_SHOW_PENDING:
            raise HTTPException(status_code=400, detail="Booking is not awaiting a no-show response")

        actor_role = _booking_role_of(booking, body.auth_id)
        if actor_role not in (ROLE_CUSTOMER, ROLE_PROVIDER):
            raise HTTPException(status_code=403, detail="You are not a participant in this booking")

        reporter_role = (booking.get("no_show_reporter_role") or "").lower()
        if actor_role == reporter_role:
            raise HTTPException(status_code=403, detail="Only the opposite party can dispute")

        upd = (
            supabase.table("bookings")
            .update({
                "status": STATUS_DISPUTED,
                "dispute_opened": True,
                "dispute_reason": (body.reason or "")[:500] or None,
                "dispute_opened_at": datetime.now(timezone.utc).isoformat(),
                "dispute_opened_by": body.auth_id,
            })
            .eq("id", booking_id)
            .eq("status", STATUS_NO_SHOW_PENDING)
            .execute()
        )
        if not upd.data:
            raise HTTPException(status_code=409, detail="Booking already finalized or updated")

        reporter_auth_id = booking.get("no_show_reported_by")
        meta = {"booking_id": booking_id, "actor_role": actor_role}

        if reporter_auth_id:
            await create_notification(
                recipient_auth_id=reporter_auth_id,
                notification_type="dispute_opened",
                title="Your no-show report was disputed",
                message=(
                    "The other party disputes your no-show report. "
                    "Our team will review the case shortly. No automatic action will be taken."
                ),
                actor_auth_id=body.auth_id,
                metadata=meta,
            )

        await create_notification(
            recipient_auth_id=body.auth_id,
            notification_type="dispute_opened",
            title="Dispute submitted",
            message="Your dispute has been recorded. Our team will review the case shortly.",
            metadata={**meta, "self_dispute": True},
        )

        return {"success": True, "booking_id": booking_id, "status": STATUS_DISPUTED}

    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"[no_show] dispute failed: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to dispute no-show: {str(e)}")


@api_router.get("/admin/no-show/cases")
def admin_list_no_show_cases(
    x_admin_key: str = Header(None, alias="X-ADMIN-KEY"),
    include_resolved: bool = Query(False, description="Include user_no_show / provider_no_show too"),
):
    """Admin tool to list pending no-show / disputed bookings. Protected by X-ADMIN-KEY."""
    admin_key = os.environ.get("ADMIN_DASH_KEY")
    if not admin_key:
        raise HTTPException(status_code=503, detail="ADMIN_DASH_KEY not configured")
    if not x_admin_key or x_admin_key != admin_key:
        raise HTTPException(status_code=401, detail="Invalid or missing admin key")

    statuses = [STATUS_NO_SHOW_PENDING, STATUS_DISPUTED]
    if include_resolved:
        statuses = statuses + [STATUS_USER_NO_SHOW, STATUS_PROVIDER_NO_SHOW]

    try:
        resp = (
            supabase.table("bookings")
            .select("*")
            .in_("status", statuses)
            .order("no_show_reported_at", desc=True)
            .limit(200)
            .execute()
        )
        rows = resp.data or []
        return {"count": len(rows), "cases": rows}
    except Exception as e:
        logging.error(f"[no_show] admin list failed: {e}")
        try:
            resp = supabase.table("bookings").select("*").in_("status", statuses).limit(200).execute()
            return {"count": len(resp.data or []), "cases": resp.data or []}
        except Exception as e2:
            raise HTTPException(status_code=500, detail=f"Failed to list cases: {str(e2)}")


@api_router.post("/admin/no-show/run")
async def admin_run_no_show_finalization(
    x_admin_key: str = Header(None, alias="X-ADMIN-KEY")
):
    """Manually trigger the no-show finalization scan. Protected by X-ADMIN-KEY."""
    admin_key = os.environ.get("ADMIN_DASH_KEY")
    if not admin_key:
        raise HTTPException(status_code=503, detail="ADMIN_DASH_KEY not configured")
    if not x_admin_key or x_admin_key != admin_key:
        raise HTTPException(status_code=401, detail="Invalid or missing admin key")

    stats = await finalize_expired_no_shows(
        supabase,
        _release_escrow_to_provider,
        _refund_escrow_to_customer,
        create_notification,
    )
    return {"success": True, "stats": stats}




# ==================== REVIEWS MODELS (Phase 3) ====================

class ReviewCreate(BaseModel):
    booking_id: int
    rating: int = Field(..., ge=1, le=5, description="Rating from 1 to 5")
    comment: Optional[str] = None

class ReviewReply(BaseModel):
    provider_reply: str = Field(..., min_length=1, description="Provider's reply to the review")

class ReviewResponse(BaseModel):
    id: int
    booking_id: int
    reviewer_auth_id: str
    provider_auth_id: str
    rating: int
    comment: Optional[str] = None
    provider_reply: Optional[str] = None
    created_at: str
    replied_at: Optional[str] = None
    reviewer_name: Optional[str] = None


# ==================== REVIEWS ENDPOINTS (Phase 3) ====================

def _get_provider_uuid_from_booking(booking: dict) -> Optional[str]:
    """Get provider UUID from booking, handling both provider_id and stylist_auth_id fields."""
    return booking.get("provider_id") or booking.get("stylist_auth_id")


@api_router.post("/reviews", status_code=status.HTTP_201_CREATED)
def create_review(
    review: ReviewCreate,
    auth_id: str = Query(..., description="Reviewer's auth_id (UUID)")
):
    """Create a review for a completed booking (customer only)"""
    try:
        if not check_table_exists("reviews"):
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Reviews table not available"
            )
        
        # Validate booking exists
        booking_response = supabase.table("bookings").select("*").eq("id", review.booking_id).execute()
        if not booking_response.data:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Booking not found"
            )
        
        booking = booking_response.data[0]
        
        # Validate reviewer is the customer of this booking
        if _confirmer_of(booking) != auth_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You can only review your own bookings"
            )
        
        # Validate booking is completed
        if booking.get("status") != "completed":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="You can only review completed bookings"
            )
        
        # Get provider_auth_id from booking
        provider_auth_id = _get_provider_uuid_from_booking(booking)
        if not provider_auth_id:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Could not determine provider for this booking"
            )
        
        # Create review
        review_data = {
            "booking_id": review.booking_id,
            "reviewer_auth_id": auth_id,
            "provider_auth_id": provider_auth_id,
            "rating": review.rating,
            "comment": review.comment,
            "created_at": datetime.utcnow().isoformat()
        }
        
        try:
            result = supabase.table("reviews").insert(review_data).execute()
        except Exception as e:
            error_str = str(e).lower()
            # Handle unique constraint violation
            if "unique" in error_str or "duplicate" in error_str or "23505" in error_str:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="You have already reviewed this booking"
                )
            raise
        
        if not result.data:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Failed to create review"
            )
        
        # Create notification for provider about new review
        try:
            # Get reviewer name
            reviewer_response = supabase.table("users").select("name").eq("auth_id", auth_id).execute()
            reviewer_name = "A customer"
            if reviewer_response.data:
                reviewer_name = reviewer_response.data[0].get("name") or "A customer"
            
            notification_data = {
                "recipient_auth_id": provider_auth_id,
                "actor_auth_id": auth_id,
                "type": "new_review",
                "title": "New Review Received",
                "message": f"{reviewer_name} left a {review.rating}-star review for booking #{review.booking_id}",
                "metadata": {
                    "booking_id": review.booking_id,
                    "review_id": result.data[0]["id"],
                    "rating": review.rating
                },
                "read": False,
                "created_at": datetime.utcnow().isoformat()
            }
            supabase.table("notifications").insert(notification_data).execute()
        except Exception as notif_err:
            logging.warning(f"Failed to create review notification: {notif_err}")
        
        return result.data[0]
    
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Failed to create review: {str(e)}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to create review: {str(e)}"
        )


@api_router.get("/providers/{provider_auth_id}/reviews")
def get_provider_reviews(
    provider_auth_id: str,
    limit: int = Query(20, ge=1, le=100),
    offset: int = Query(0, ge=0)
):
    """Get reviews for a provider with aggregate stats"""
    try:
        if not check_table_exists("reviews"):
            return {
                "reviews": [],
                "avg_rating": 0,
                "total_reviews": 0
            }
        
        # Get reviews with pagination
        reviews_response = supabase.table("reviews").select("*").eq(
            "provider_auth_id", provider_auth_id
        ).order("created_at", desc=True).range(offset, offset + limit - 1).execute()
        
        reviews = reviews_response.data or []
        
        # Get aggregate stats (total count and average)
        all_reviews_response = supabase.table("reviews").select("rating").eq(
            "provider_auth_id", provider_auth_id
        ).execute()
        all_ratings = [r["rating"] for r in (all_reviews_response.data or [])]
        total_reviews = len(all_ratings)
        avg_rating = round(sum(all_ratings) / total_reviews, 1) if total_reviews > 0 else 0
        
        # Batch fetch reviewer names to avoid N+1
        reviewer_ids = list(set(r.get("reviewer_auth_id") for r in reviews if r.get("reviewer_auth_id")))
        reviewer_names_map = {}
        if reviewer_ids:
            users_response = supabase.table("users").select("auth_id, name").in_("auth_id", reviewer_ids).execute()
            for u in users_response.data or []:
                reviewer_names_map[u.get("auth_id")] = u.get("name") or "Anonymous"
        
        # Enrich reviews with reviewer names
        enriched_reviews = []
        for review in reviews:
            enriched = {**review}
            enriched["reviewer_name"] = reviewer_names_map.get(review.get("reviewer_auth_id"), "Anonymous")
            enriched_reviews.append(enriched)
        
        return {
            "reviews": enriched_reviews,
            "avg_rating": avg_rating,
            "total_reviews": total_reviews
        }
    
    except Exception as e:
        logging.error(f"Failed to fetch provider reviews: {str(e)}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to fetch reviews: {str(e)}"
        )


@api_router.get("/reviews/me")
def get_my_reviews(
    auth_id: str = Query(..., description="User's auth_id (UUID)"),
    role: str = Query(..., description="Role: 'customer' or 'provider'"),
    limit: int = Query(50, ge=1, le=100),
    offset: int = Query(0, ge=0)
):
    """Get reviews for the current user (as customer or provider)"""
    try:
        if not check_table_exists("reviews"):
            return []
        
        if role == "customer":
            # Reviews the user has written
            reviews_response = supabase.table("reviews").select("*").eq(
                "reviewer_auth_id", auth_id
            ).order("created_at", desc=True).range(offset, offset + limit - 1).execute()
        elif role == "provider":
            # Reviews the user has received
            reviews_response = supabase.table("reviews").select("*").eq(
                "provider_auth_id", auth_id
            ).order("created_at", desc=True).range(offset, offset + limit - 1).execute()
        else:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Role must be 'customer' or 'provider'"
            )
        
        reviews = reviews_response.data or []
        
        # Batch fetch names for context
        reviewer_ids = list(set(r.get("reviewer_auth_id") for r in reviews if r.get("reviewer_auth_id")))
        provider_ids = list(set(r.get("provider_auth_id") for r in reviews if r.get("provider_auth_id")))
        all_auth_ids = list(set(reviewer_ids + provider_ids))
        
        names_map = {}
        if all_auth_ids:
            users_response = supabase.table("users").select("auth_id, name").in_("auth_id", all_auth_ids).execute()
            for u in users_response.data or []:
                names_map[u.get("auth_id")] = u.get("name") or "User"
        
        # Enrich reviews
        enriched_reviews = []
        for review in reviews:
            enriched = {**review}
            enriched["reviewer_name"] = names_map.get(review.get("reviewer_auth_id"), "Anonymous")
            enriched["provider_name"] = names_map.get(review.get("provider_auth_id"), "Provider")
            enriched_reviews.append(enriched)
        
        return enriched_reviews
    
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Failed to fetch my reviews: {str(e)}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to fetch reviews: {str(e)}"
        )


@api_router.get("/reviews/by-booking/{booking_id}")
def get_review_by_booking(
    booking_id: int,
    auth_id: str = Query(..., description="User's auth_id to verify access")
):
    """Get review for a specific booking (if exists)"""
    try:
        if not check_table_exists("reviews"):
            return None
        
        # Verify user has access to this booking
        booking_response = supabase.table("bookings").select("*").eq("id", booking_id).execute()
        if not booking_response.data:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Booking not found"
            )
        
        booking = booking_response.data[0]
        provider_uuid = _get_provider_uuid_from_booking(booking)
        
        # Only customer or provider of the booking can see the review
        if booking.get("customer_auth_id") != auth_id and provider_uuid != auth_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Not authorized to view this review"
            )
        
        # Get review
        review_response = supabase.table("reviews").select("*").eq("booking_id", booking_id).execute()
        
        if not review_response.data:
            return None
        
        review = review_response.data[0]
        
        # Get reviewer name
        reviewer_name = "Anonymous"
        if review.get("reviewer_auth_id"):
            user_response = supabase.table("users").select("name").eq("auth_id", review["reviewer_auth_id"]).execute()
            if user_response.data:
                reviewer_name = user_response.data[0].get("name") or "Anonymous"
        
        review["reviewer_name"] = reviewer_name
        return review
    
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Failed to fetch review for booking: {str(e)}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to fetch review: {str(e)}"
        )


@api_router.post("/reviews/{review_id}/reply")
def reply_to_review(
    review_id: int,
    reply: ReviewReply,
    auth_id: str = Query(..., description="Provider's auth_id (UUID)")
):
    """Provider replies to a review"""
    try:
        if not check_table_exists("reviews"):
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Reviews table not available"
            )
        
        # Get the review
        review_response = supabase.table("reviews").select("*").eq("id", review_id).execute()
        if not review_response.data:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Review not found"
            )
        
        review = review_response.data[0]
        
        # Verify the provider owns this review
        if review.get("provider_auth_id") != auth_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only the provider can reply to this review"
            )
        
        # Update with reply (allow overwrite for edits)
        update_data = {
            "provider_reply": reply.provider_reply,
            "replied_at": datetime.utcnow().isoformat()
        }
        
        result = supabase.table("reviews").update(update_data).eq("id", review_id).execute()
        
        if not result.data:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Failed to save reply"
            )
        
        # Create notification for reviewer about the reply
        try:
            # Get provider name
            provider_response = supabase.table("users").select("name").eq("auth_id", auth_id).execute()
            provider_name = "The provider"
            if provider_response.data:
                provider_name = provider_response.data[0].get("name") or "The provider"
            
            notification_data = {
                "recipient_auth_id": review.get("reviewer_auth_id"),
                "actor_auth_id": auth_id,
                "type": "review_reply",
                "title": "Provider Replied to Your Review",
                "message": f"{provider_name} replied to your review for booking #{review.get('booking_id')}",
                "metadata": {
                    "booking_id": review.get("booking_id"),
                    "review_id": review_id
                },
                "read": False,
                "created_at": datetime.utcnow().isoformat()
            }
            supabase.table("notifications").insert(notification_data).execute()
        except Exception as notif_err:
            logging.warning(f"Failed to create reply notification: {notif_err}")
        
        return result.data[0]
    
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Failed to reply to review: {str(e)}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to save reply: {str(e)}"
        )


# ==================== ROOT ENDPOINT ====================

@api_router.get("/")
def root():
    return {
        "message": "Beauty Stylist Marketplace API",
        "version": "1.0.0",
        "database": "Supabase PostgreSQL",
        "endpoints": {
            "users": "/api/users",
            "stylists": "/api/stylists",
            "wallets": "/api/wallets",
            "test_connection": "/api/test-connection"
        }
    }


@api_router.post("/migrate/backfill-customer-auth-ids")
def backfill_customer_auth_ids():
    """Backfill customer_auth_id for existing bookings that only have customer_id (integer)"""
    try:
        if not check_table_exists("bookings"):
            return {"message": "No bookings table", "updated": 0}
        
        # Get all bookings without customer_auth_id but with customer_id
        bookings_response = supabase.table("bookings").select("id, customer_id").is_("customer_auth_id", "null").execute()
        bookings = bookings_response.data or []
        
        updated_count = 0
        for booking in bookings:
            customer_id = booking.get("customer_id")
            if customer_id:
                # Look up auth_id from users table
                user_response = supabase.table("users").select("auth_id").eq("id", customer_id).execute()
                if user_response.data and user_response.data[0].get("auth_id"):
                    auth_id = user_response.data[0]["auth_id"]
                    # Update the booking
                    supabase.table("bookings").update({"customer_auth_id": auth_id}).eq("id", booking["id"]).execute()
                    updated_count += 1
        
        return {"message": f"Backfill complete", "updated": updated_count, "total_checked": len(bookings)}
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to backfill: {str(e)}"
        )


# ====================================================================
# BOOKING REMINDERS - manual trigger (admin-protected)
# ====================================================================

@api_router.post("/admin/booking-reminders/run")
async def admin_run_booking_reminders(
    x_admin_key: str = Header(None, alias="X-ADMIN-KEY")
):
    """
    Manually trigger the booking-reminder scan. Useful for testing and ops.

    Protected by X-ADMIN-KEY (uses ADMIN_DASH_KEY env var).
    """
    admin_key = os.environ.get("ADMIN_DASH_KEY")
    if not admin_key:
        raise HTTPException(status_code=503, detail="ADMIN_DASH_KEY not configured")
    if not x_admin_key or x_admin_key != admin_key:
        raise HTTPException(status_code=401, detail="Invalid or missing admin key")

    stats = await scan_and_create_reminders(supabase, create_notification)
    return {"success": True, "stats": stats}


# ====================================================================
# PHASE 4 - MULTI-STAFF (Salons / Business Providers)
# --------------------------------------------------------------------
# Fully additive. Staff entries are profile-only records owned by an
# existing provider's Supabase Auth account (business_auth_id). No new
# authentication is introduced.
# Requires migration: /app/backend/migrations/phase4_multi_staff.sql
# ====================================================================

class StaffCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=255)
    role: Optional[str] = Field(None, max_length=100)
    photo_url: Optional[str] = None
    bio: Optional[str] = None
    is_active: bool = True
    display_order: int = 0
    gender: Optional[str] = Field(None, max_length=20)
    service_ids: Optional[List[int]] = None  # services from the business catalog

class StaffUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=1, max_length=255)
    role: Optional[str] = Field(None, max_length=100)
    photo_url: Optional[str] = None
    bio: Optional[str] = None
    is_active: Optional[bool] = None
    display_order: Optional[int] = None
    gender: Optional[str] = Field(None, max_length=20)

def _clean_gender(value) -> Optional[str]:
    v = str(value or "").strip().lower()
    return v if v in ("male", "female") else None


class StaffServicesUpdate(BaseModel):
    service_ids: List[int] = Field(default_factory=list)

class StaffWeeklyDay(BaseModel):
    day_of_week: int = Field(..., ge=0, le=6)
    is_available: bool = False
    start_time: Optional[str] = None
    end_time: Optional[str] = None

    @validator('start_time', 'end_time', pre=True)
    def _val_time(cls, v):
        if v is None or v == "":
            return None
        if not re.match(r'^([01]?[0-9]|2[0-3]):[0-5][0-9]$', v):
            raise ValueError('Time must be in HH:MM format')
        return v

class StaffAvailabilityUpdate(BaseModel):
    weekly: List[StaffWeeklyDay]


def _require_staff_table():
    if not check_table_exists("staff"):
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Multi-staff is not enabled. Run migration phase4_multi_staff.sql in Supabase."
        )


def _load_staff_or_404(staff_id: int) -> dict:
    _require_staff_table()
    res = supabase.table("staff").select("*").eq("id", staff_id).execute()
    if not res.data:
        raise HTTPException(status_code=404, detail="Staff member not found")
    return res.data[0]


def _assert_staff_owner(staff_row: dict, auth_id: str):
    if not auth_id:
        raise HTTPException(status_code=401, detail="auth_id required")
    if staff_row.get("business_auth_id") != auth_id:
        raise HTTPException(status_code=403, detail="You do not own this staff member")


def _get_staff_service_ids(staff_id: int) -> List[int]:
    if not check_table_exists("staff_services"):
        return []
    try:
        res = supabase.table("staff_services").select("service_id").eq("staff_id", staff_id).execute()
        return [row["service_id"] for row in (res.data or [])]
    except Exception:
        return []


def _get_staff_weekly(staff_id: int) -> List[dict]:
    if not check_table_exists("staff_availability"):
        return []
    try:
        res = supabase.table("staff_availability").select("*").eq("staff_id", staff_id).execute()
        return res.data or []
    except Exception:
        return []


def _stylist_for_auth(auth_id: str) -> Optional[dict]:
    u = supabase.table("users").select("id, account_type").eq("auth_id", auth_id).limit(1).execute().data
    if not u:
        return None
    st = supabase.table("stylists").select("*").eq("user_id", u[0]["id"]).limit(1).execute().data
    row = st[0] if st else None
    if row is not None:
        row["_account_type"] = u[0].get("account_type")
    return row


def _stylist_is_business(st: dict) -> bool:
    # Business if either the provider profile or the signup account type says so
    return st.get("provider_type") == "business" or st.get("_account_type") == "business"


def _is_business_provider(auth_id: str) -> bool:
    st = _stylist_for_auth(auth_id)
    return bool(st) and _stylist_is_business(st)


def _require_business(auth_id: str, what: str):
    if not _is_business_provider(auth_id):
        raise HTTPException(status_code=403, detail=f"{what} is available to Business accounts only. Individual accounts work solo.")


class WorkspaceImage(BaseModel):
    url: str
    caption: Optional[str] = None


class WorkspaceImagesIn(BaseModel):
    images: List[WorkspaceImage] = []


@api_router.get("/providers/{provider_id}/workspace-images")
async def get_workspace_images(provider_id: int):
    auth = await get_provider_auth_id(provider_id)
    if not auth:
        raise HTTPException(status_code=404, detail="Provider not found")
    st = _stylist_for_auth(auth) or {}
    if not st or not _stylist_is_business(st):
        return {"images": []}
    return {"images": st.get("workspace_images") or []}


@api_router.put("/workspace-images")
def save_workspace_images(payload: WorkspaceImagesIn, authorization: Optional[str] = Header(None)):
    """Business providers set their shop / salon photos (max 12)."""
    from consultation_routes import _current_auth_id
    auth_id = _current_auth_id(authorization)
    _require_business(auth_id, "Shop photos")
    imgs = [{"url": i.url.strip(), "caption": (i.caption or "").strip()[:80]} for i in payload.images if i.url and i.url.strip()]
    if len(imgs) > 12:
        raise HTTPException(status_code=400, detail="You can show up to 12 photos")
    st = _stylist_for_auth(auth_id)
    try:
        supabase.table("stylists").update({"workspace_images": imgs}).eq("id", st["id"]).execute()
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=503, detail="Shop photos are not set up yet. Run phase44_workspace_images.sql in Supabase.") from exc
    return {"images": imgs}


@api_router.post("/staff", status_code=status.HTTP_201_CREATED)
def create_staff(payload: StaffCreate, auth_id: str = Query(..., description="Business owner's auth_id (UUID)")):
    """Create a staff member under the requester's business account."""
    _require_staff_table()
    _require_business(auth_id, "Adding staff")
    try:
        row = {
            "business_auth_id": auth_id,
            "name": payload.name,
            "role": payload.role,
            "photo_url": payload.photo_url,
            "bio": payload.bio,
            "is_active": payload.is_active,
            "display_order": payload.display_order,
        }
        if getattr(payload, "gender", None):
            row["gender"] = _clean_gender(payload.gender)
        try:
            res = supabase.table("staff").insert(row).execute()
        except Exception as ins_err:  # noqa: BLE001
            if "gender" in str(ins_err).lower() and "gender" in row:
                row.pop("gender")
                res = supabase.table("staff").insert(row).execute()
            else:
                raise
        if not res.data:
            raise HTTPException(status_code=500, detail="Failed to create staff")
        created = res.data[0]
        staff_id = created["id"]

        # Optionally link services
        if payload.service_ids:
            links = [{"staff_id": staff_id, "service_id": sid} for sid in payload.service_ids]
            try:
                supabase.table("staff_services").insert(links).execute()
            except Exception as ex:
                logging.warning(f"Failed to link services to staff {staff_id}: {ex}")

        created["service_ids"] = _get_staff_service_ids(staff_id)
        created["weekly"] = []
        return created
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"create_staff failed: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to create staff: {e}")


@api_router.get("/staff/me")
def list_my_staff(
    auth_id: str = Query(..., description="Business owner's auth_id (UUID)"),
    include_inactive: bool = Query(True)
):
    """List all staff under the requester's business account."""
    _require_staff_table()
    try:
        q = supabase.table("staff").select("*").eq("business_auth_id", auth_id)
        if not include_inactive:
            q = q.eq("is_active", True)
        q = q.order("display_order", desc=False).order("id", desc=False)
        res = q.execute()
        staff_list = res.data or []
        # Attach service_ids per staff member (small N expected per business)
        for s in staff_list:
            s["service_ids"] = _get_staff_service_ids(s["id"])
        return {"staff": staff_list, "total": len(staff_list)}
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"list_my_staff failed: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to list staff: {e}")


@api_router.get("/staff/{staff_id}")
def get_staff_detail(staff_id: int):
    """Get full detail for a single staff member (public-safe fields)."""
    row = _load_staff_or_404(staff_id)
    row["service_ids"] = _get_staff_service_ids(staff_id)
    row["weekly"] = _get_staff_weekly(staff_id)
    return row


@api_router.put("/staff/{staff_id}")
def update_staff(
    staff_id: int,
    payload: StaffUpdate,
    auth_id: str = Query(..., description="Business owner's auth_id (UUID)")
):
    """Update a staff member's profile (owner only)."""
    row = _load_staff_or_404(staff_id)
    _assert_staff_owner(row, auth_id)
    try:
        update_data = {k: v for k, v in payload.dict(exclude_unset=True).items()}
        if "gender" in update_data:
            update_data["gender"] = _clean_gender(update_data["gender"])
        if not update_data:
            return row
        try:
            res = supabase.table("staff").update(update_data).eq("id", staff_id).execute()
        except Exception as upd_err:  # noqa: BLE001
            if "gender" in str(upd_err).lower() and "gender" in update_data:
                update_data.pop("gender")
                if not update_data:
                    return row
                res = supabase.table("staff").update(update_data).eq("id", staff_id).execute()
            else:
                raise
        if not res.data:
            raise HTTPException(status_code=500, detail="Failed to update staff")
        out = res.data[0]
        out["service_ids"] = _get_staff_service_ids(staff_id)
        out["weekly"] = _get_staff_weekly(staff_id)
        return out
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"update_staff failed: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to update staff: {e}")


@api_router.delete("/staff/{staff_id}", status_code=status.HTTP_200_OK)
def delete_staff(
    staff_id: int,
    auth_id: str = Query(..., description="Business owner's auth_id (UUID)"),
    hard: bool = Query(False, description="If true, hard-delete (will fail if bookings reference this staff)")
):
    """Soft-delete (set is_active=False) by default. Pass hard=true to delete row."""
    row = _load_staff_or_404(staff_id)
    _assert_staff_owner(row, auth_id)
    try:
        if hard:
            supabase.table("staff").delete().eq("id", staff_id).execute()
            return {"success": True, "hard_deleted": True}
        supabase.table("staff").update({"is_active": False}).eq("id", staff_id).execute()
        return {"success": True, "hard_deleted": False}
    except Exception as e:
        logging.error(f"delete_staff failed: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to delete staff: {e}")


@api_router.put("/staff/{staff_id}/services")
def set_staff_services(
    staff_id: int,
    payload: StaffServicesUpdate,
    auth_id: str = Query(..., description="Business owner's auth_id (UUID)")
):
    """Replace the set of services a staff member offers."""
    row = _load_staff_or_404(staff_id)
    _assert_staff_owner(row, auth_id)
    if not check_table_exists("staff_services"):
        raise HTTPException(status_code=503, detail="staff_services table missing - run migration.")
    try:
        # Replace strategy: delete all then insert new
        supabase.table("staff_services").delete().eq("staff_id", staff_id).execute()
        if payload.service_ids:
            # Deduplicate
            unique = list({int(s) for s in payload.service_ids})
            rows = [{"staff_id": staff_id, "service_id": sid} for sid in unique]
            supabase.table("staff_services").insert(rows).execute()
        return {"staff_id": staff_id, "service_ids": _get_staff_service_ids(staff_id)}
    except Exception as e:
        logging.error(f"set_staff_services failed: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to set staff services: {e}")


@api_router.put("/staff/{staff_id}/availability")
def set_staff_availability(
    staff_id: int,
    payload: StaffAvailabilityUpdate,
    auth_id: str = Query(..., description="Business owner's auth_id (UUID)")
):
    """Set weekly availability for a staff member (replaces all 7 days)."""
    row = _load_staff_or_404(staff_id)
    _assert_staff_owner(row, auth_id)
    if not check_table_exists("staff_availability"):
        raise HTTPException(status_code=503, detail="staff_availability table missing - run migration.")
    try:
        # Validate time pairs
        for d in payload.weekly:
            if d.is_available:
                if not d.start_time or not d.end_time:
                    raise HTTPException(
                        status_code=400,
                        detail=f"day_of_week={d.day_of_week}: start_time and end_time required when is_available=true"
                    )
                if not validate_time_range(d.start_time, d.end_time):
                    raise HTTPException(
                        status_code=400,
                        detail=f"day_of_week={d.day_of_week}: start_time must be before end_time"
                    )

        # Replace all 7 days
        supabase.table("staff_availability").delete().eq("staff_id", staff_id).execute()
        rows = []
        for d in payload.weekly:
            rows.append({
                "staff_id": staff_id,
                "day_of_week": d.day_of_week,
                "is_available": d.is_available,
                "start_time": d.start_time,
                "end_time": d.end_time,
            })
        if rows:
            supabase.table("staff_availability").insert(rows).execute()

        return {"staff_id": staff_id, "weekly": _get_staff_weekly(staff_id)}
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"set_staff_availability failed: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to set availability: {e}")


@api_router.get("/providers/{provider_id}/staff")
async def list_provider_staff_public(provider_id: int, active_only: bool = Query(True)):
    """Public list of staff for a provider (for customer booking picker).

    ``provider_id`` is the legacy integer user id (consistent with other public provider endpoints).
    """
    if not check_table_exists("staff"):
        return {"staff": [], "total": 0}
    provider_uuid = await get_provider_auth_id(provider_id)
    if not provider_uuid:
        raise HTTPException(status_code=404, detail="Provider not found")
    try:
        def _staff_query(cols: str):
            q = supabase.table("staff").select(cols).eq("business_auth_id", provider_uuid)
            if active_only:
                q = q.eq("is_active", True)
            return q.order("display_order", desc=False).order("id", desc=False).execute()

        try:
            res = _staff_query("id, name, role, photo_url, bio, is_active, display_order, gender")
        except Exception:  # noqa: BLE001  (phase54 gender column not migrated yet)
            res = _staff_query("id, name, role, photo_url, bio, is_active, display_order")
        staff_list = res.data or []
        for s in staff_list:
            s["service_ids"] = _get_staff_service_ids(s["id"])
        # Each member's own weekly hours. A member with no rows of their own simply follows the
        # business hours (that is how booking slots are computed), so that is not "unavailable".
        weekly_by_staff: Dict[Any, list] = {}
        try:
            ids = [s["id"] for s in staff_list]
            if ids and check_table_exists("staff_availability"):
                av = supabase.table("staff_availability").select("staff_id, day_of_week, is_available, start_time, end_time").in_("staff_id", ids).order("day_of_week").execute().data or []
                for a in av:
                    weekly_by_staff.setdefault(a["staff_id"], []).append({
                        "day_of_week": a.get("day_of_week"),
                        "is_available": bool(a.get("is_available")),
                        "start_time": (a.get("start_time") or "")[:5],
                        "end_time": (a.get("end_time") or "")[:5],
                    })
        except Exception as _e:  # noqa: BLE001
            logging.warning("staff availability lookup skipped: %s", _e)
        for s in staff_list:
            s["weekly"] = weekly_by_staff.get(s["id"], [])
            s["follows_business_hours"] = not s["weekly"]
            s["has_schedule"] = s["follows_business_hours"] or any(w["is_available"] for w in s["weekly"])
        return {"staff": staff_list, "total": len(staff_list)}
    except Exception as e:
        logging.error(f"list_provider_staff_public failed: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to list staff: {e}")


@api_router.get("/staff/{staff_id}/available-slots")
async def get_staff_available_slots(
    staff_id: int,
    date: str = Query(..., description="Date in YYYY-MM-DD format"),
    service_duration: int = Query(..., ge=10, description="Service duration in minutes")
):
    """Get available booking slots for a specific staff member."""
    row = _load_staff_or_404(staff_id)
    # Find the staff owner's integer provider_id
    business_auth_id = row.get("business_auth_id")
    user_res = supabase.table("users").select("id").eq("auth_id", business_auth_id).execute()
    if not user_res.data:
        raise HTTPException(status_code=404, detail="Owner user not found")
    provider_int_id = user_res.data[0]["id"]
    try:
        return await _get_available_slots_internal(
            provider_id=provider_int_id,
            requested_date=date,
            service_duration=service_duration,
            staff_id=staff_id
        )
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to get staff slots: {e}")


# ====================================================================
# END PHASE 4 - MULTI-STAFF
# ====================================================================


# ====================================================================
# PHASE 4 - SOCIAL FEED LITE
# ====================================================================
# Requires migration: /app/backend/migrations/phase4_social_feed.sql
# Tables: provider_posts, provider_post_likes
# All endpoints fail gracefully with 503 if tables are missing.
# ====================================================================

class ReportAdminUpdate(BaseModel):
    status: Optional[str] = None     # 'pending' | 'under_review' | 'resolved' | 'dismissed'
    admin_notes: Optional[str] = None
    resolved_by_auth_id: Optional[str] = None


class ShopServiceAdminUpdate(BaseModel):
    is_active: Optional[bool] = None
    price: Optional[float] = None
    duration_minutes: Optional[int] = None
    description: Optional[str] = None
    action: Optional[str] = None  # 'approve' | 'unapprove' | 'hide' | 'restore'
    stock: Optional[int] = None

# Models
class FeedPostCreate(BaseModel):
    image_url: Optional[str] = None
    image_urls: Optional[List[str]] = None
    video_url: Optional[str] = None
    media_type: Optional[str] = "photo"
    video_duration_seconds: Optional[float] = None
    caption: Optional[str] = Field(None, max_length=2000)

    @validator("image_url", "video_url")
    def _val_single_media(cls, v):
        if not v:
            return None
        v = v.strip()
        # http(s) storage URLs (preferred). data: images are still accepted for older app versions.
        if v.startswith("http://") or v.startswith("https://"):
            return v
        if v.startswith("data:image/") and len(v) <= 9_000_000:
            return v
        raise ValueError("media must be an http(s) URL")

    @validator("image_urls", each_item=True)
    def _val_urls(cls, v):
        v = (v or "").strip()
        if not (v.startswith("http://") or v.startswith("https://")):
            raise ValueError("image_urls must be http(s) URLs")
        return v

    @validator("media_type")
    def _val_media_type(cls, v):
        return "video" if v == "video" else "photo"


class FeedPostUpdate(BaseModel):
    caption: Optional[str] = Field(None, max_length=2000)
    is_active: Optional[bool] = None


def _require_feed_tables():
    """Fail gracefully (503) if the social-feed tables are missing."""
    if not check_table_exists("provider_posts"):
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Social feed not enabled. Run migration phase4_social_feed.sql in Supabase."
        )


async def _get_user_by_auth_id(auth_id: str) -> Optional[dict]:
    """Helper to load a users row by auth_id (UUID). Returns None on failure."""
    try:
        res = supabase.table("users").select("id, auth_id, name, role").eq("auth_id", auth_id).limit(1).execute()
        if res.data:
            return res.data[0]
    except Exception:
        pass
    return None


def _enrich_post(post: dict, viewer_auth_id: Optional[str] = None) -> dict:
    """Attach provider info + viewer-specific liked flag to a post row."""
    enriched = dict(post)
    if post.get("is_official"):
        from official_shop_routes import official_provider_payload
        enriched["provider"] = official_provider_payload()
        enriched["liked_by_me"] = False
        if viewer_auth_id and check_table_exists("provider_post_likes"):
            try:
                like_res = supabase.table("provider_post_likes").select("id").eq("post_id", post["id"]).eq("user_auth_id", viewer_auth_id).limit(1).execute()
                enriched["liked_by_me"] = bool(like_res.data)
            except Exception:
                pass
        return enriched
    provider_id = post.get("provider_id")
    provider_auth_id = post.get("provider_auth_id")

    # Provider name / photo from users + stylists tables (best-effort)
    provider_name = None
    provider_photo = None
    provider_business_name = None
    provider_type = None
    provider_city = None
    try:
        if provider_auth_id:
            u_res = supabase.table("users").select(
                "id, name, city, country"
            ).eq("auth_id", provider_auth_id).limit(1).execute()
            if u_res.data:
                provider_name = u_res.data[0].get("name")
                provider_city = u_res.data[0].get("city")
                # capture int id for stylists lookup if we don't have it
                if not provider_id:
                    provider_id = u_res.data[0].get("id")
        if provider_id and not provider_name:
            u2 = supabase.table("users").select("name, city, auth_id").eq("id", provider_id).limit(1).execute()
            if u2.data:
                provider_name = u2.data[0].get("name")
                provider_city = provider_city or u2.data[0].get("city")
                provider_auth_id = provider_auth_id or u2.data[0].get("auth_id")
        if provider_id:
            s_res = supabase.table("stylists").select(
                "user_id, business_name, provider_type, photo_url"
            ).eq("user_id", provider_id).limit(1).execute()
            if s_res.data:
                provider_business_name = s_res.data[0].get("business_name")
                provider_type = s_res.data[0].get("provider_type")
                provider_photo = s_res.data[0].get("photo_url")
    except Exception as ex:
        logging.warning(f"_enrich_post lookup failed for post {post.get('id')}: {ex}")

    display_name = provider_business_name if (provider_type == "business" and provider_business_name) else (provider_name or provider_business_name)
    enriched["provider"] = {
        "id": provider_id,
        "auth_id": provider_auth_id,
        "name": provider_name,
        "business_name": provider_business_name,
        "provider_type": provider_type,
        "photo_url": provider_photo,
        "city": provider_city,
        "display_name": display_name or "Provider",
    }

    # Has the viewer liked this post?
    enriched["liked_by_me"] = False
    if viewer_auth_id and check_table_exists("provider_post_likes"):
        try:
            like_res = supabase.table("provider_post_likes").select("id").eq(
                "post_id", post["id"]
            ).eq("user_auth_id", viewer_auth_id).limit(1).execute()
            enriched["liked_by_me"] = bool(like_res.data)
        except Exception:
            pass

    return enriched


_PRO_CACHE: Dict[str, Any] = {"at": 0.0, "ids": set()}


_CERT_CACHE = {"at": 0.0, "ids": set()}


def _certification_label(auth_id) -> dict:
    """Name and specialty of the provider's current approved certificate, for the profile page."""
    out = {"certification_name": None, "certification_specialty": None}
    if not auth_id or auth_id not in _certified_auth_ids():
        return out
    try:
        today = datetime.utcnow().date()
        rows = supabase.table("provider_certifications").select("*").eq("provider_auth_id", auth_id).order("created_at", desc=True).limit(10).execute().data or []
        for r in rows:
            if not (r.get("status") == "approved" or r.get("verification_status") == "approved") or r.get("is_active") is False:
                continue
            exp = r.get("expiry_date") or r.get("expires_at")
            if exp:
                try:
                    if datetime.fromisoformat(str(exp).replace("Z", "+00:00")).date() < today:
                        continue
                except ValueError:
                    continue
            out["certification_name"] = r.get("certification_name") or r.get("name") or r.get("title")
            out["certification_specialty"] = r.get("specialty")
            break
    except Exception as ex:  # noqa: BLE001
        logging.warning(f"_certification_label failed: {ex}")
    return out


def _certified_auth_ids() -> set:
    """Auth ids of providers with an approved, unexpired certificate (cached for 60 seconds)."""
    import time as _t
    if _t.time() - _CERT_CACHE["at"] < 60:
        return _CERT_CACHE["ids"]
    ids: set = set()
    try:
        rows = supabase.table("provider_certifications").select("*").limit(5000).execute().data or []
        today = datetime.utcnow().date()
        for r in rows:
            if not (r.get("status") == "approved" or r.get("verification_status") == "approved"):
                continue
            if r.get("is_active") is False:
                continue
            exp = r.get("expiry_date") or r.get("expires_at")
            if exp:
                try:
                    if datetime.fromisoformat(str(exp).replace("Z", "+00:00")).date() < today:
                        continue
                except ValueError:
                    continue
            if r.get("provider_auth_id"):
                ids.add(r["provider_auth_id"])
    except Exception as ex:
        logging.warning(f"_certified_auth_ids failed: {ex}")
    _CERT_CACHE.update({"at": _t.time(), "ids": ids})
    return ids


def _pro_auth_ids() -> set:
    """Auth ids of providers with an active Pro subscription (cached for 60 seconds)."""
    import time as _t
    if _t.time() - _PRO_CACHE["at"] < 60:
        return _PRO_CACHE["ids"]
    ids: set = set()
    try:
        now = datetime.now(timezone.utc).isoformat()
        rows = supabase.table("provider_subscriptions").select("provider_auth_id").eq("status", "active").gt("ends_at", now).limit(2000).execute().data or []
        ids = {r["provider_auth_id"] for r in rows if r.get("provider_auth_id")}
    except Exception as ex:  # table may not exist yet
        logging.warning(f"_pro_auth_ids failed: {ex}")
    _PRO_CACHE.update({"at": _t.time(), "ids": ids})
    return ids


def _enrich_posts(posts: list, viewer_auth_id: Optional[str] = None) -> list:
    """Batch version of _enrich_post: 3 queries total instead of 2-3 per post."""
    if not posts:
        return []
    auth_ids = list({p.get("provider_auth_id") for p in posts if p.get("provider_auth_id")})
    users_by_auth, users_by_id = {}, {}
    try:
        if auth_ids:
            for u in supabase.table("users").select("*").in_("auth_id", auth_ids).execute().data or []:
                users_by_auth[u.get("auth_id")] = u
                users_by_id[u.get("id")] = u
    except Exception as ex:
        logging.warning(f"_enrich_posts users lookup failed: {ex}")
    # Posts saved with only a numeric provider_id (no auth id) still need the author's name.
    missing_user_ids = list({
        p.get("provider_id") for p in posts
        if p.get("provider_id") and not p.get("is_official") and p.get("provider_id") not in users_by_id
    })
    if missing_user_ids:
        try:
            for u in supabase.table("users").select("*").in_("id", missing_user_ids).execute().data or []:
                users_by_id[u.get("id")] = u
                if u.get("auth_id"):
                    users_by_auth.setdefault(u.get("auth_id"), u)
        except Exception as ex:
            logging.warning(f"_enrich_posts users-by-id lookup failed: {ex}")
    provider_ids = set()
    for p in posts:
        pid = p.get("provider_id") or (users_by_auth.get(p.get("provider_auth_id")) or {}).get("id")
        if pid:
            provider_ids.add(pid)
    stylists = {}
    try:
        if provider_ids:
            for st in supabase.table("stylists").select("user_id, business_name, provider_type, photo_url").in_("user_id", list(provider_ids)).execute().data or []:
                stylists[st.get("user_id")] = st
    except Exception as ex:
        logging.warning(f"_enrich_posts stylists lookup failed: {ex}")
    liked = set()
    if viewer_auth_id:
        try:
            ids = [p["id"] for p in posts if p.get("id") is not None]
            if ids:
                for r in supabase.table("provider_post_likes").select("post_id").in_("post_id", ids).eq("user_auth_id", viewer_auth_id).execute().data or []:
                    liked.add(r.get("post_id"))
        except Exception:
            pass
    out = []
    for post in posts:
        enriched = dict(post)
        if post.get("is_official"):
            from official_shop_routes import official_provider_payload
            enriched["provider"] = official_provider_payload()
            enriched["liked_by_me"] = post.get("id") in liked
            out.append(enriched)
            continue
        provider_auth_id = post.get("provider_auth_id")
        user = users_by_auth.get(provider_auth_id) or users_by_id.get(post.get("provider_id")) or {}
        provider_id = post.get("provider_id") or user.get("id")
        provider_auth_id = provider_auth_id or user.get("auth_id")
        st = stylists.get(provider_id) or {}
        business = st.get("business_name")
        display = business if (st.get("provider_type") == "business" and business) else (user.get("name") or business)
        enriched["provider"] = {
            "id": provider_id,
            "auth_id": provider_auth_id,
            "name": user.get("name"),
            "business_name": business,
            "provider_type": st.get("provider_type"),
            "photo_url": st.get("photo_url"),
            "city": user.get("city"),
            "display_name": display or "Provider",
            "is_pro": bool(provider_auth_id and provider_auth_id in _pro_auth_ids()),
            "is_certified": bool(provider_auth_id and provider_auth_id in _certified_auth_ids()),
        }
        enriched["liked_by_me"] = post.get("id") in liked
        out.append(enriched)
    return out


@api_router.post("/feed/posts", status_code=status.HTTP_201_CREATED)
async def create_feed_post(
    payload: FeedPostCreate,
    auth_id: str = Query(..., description="Provider auth_id (UUID)")
):
    """Create a feed post. Only providers (role='stylist') may post."""
    _require_feed_tables()
    user = await _get_user_by_auth_id(auth_id)
    if not user:
        raise HTTPException(status_code=404, detail="User not found for auth_id")
    if user.get("role") != "stylist":
        raise HTTPException(status_code=403, detail="Only providers can create feed posts")

    try:
        urls = (payload.image_urls or [])[:5]
        cover = payload.image_url or (urls[0] if urls else None)
        if payload.media_type == "video":
            if not payload.video_url:
                raise HTTPException(status_code=422, detail="video_url is required for video posts")
            d = payload.video_duration_seconds
            if d is None or d <= 0 or d > 10:
                raise HTTPException(status_code=422, detail="Feed videos must be between 1 and 10 seconds")
        elif not cover:
            raise HTTPException(status_code=422, detail="Add at least one photo")
        row = {
            "provider_id": user["id"],
            "provider_auth_id": auth_id,
            "caption": (payload.caption or "").strip() or None,
            "image_url": cover or "",
            "likes_count": 0,
            "comments_count": 0,
            "is_active": True,
        }
        extra = {
            "image_urls": urls or ([cover] if cover else []),
            "video_url": payload.video_url,
            "media_type": payload.media_type,
            "video_duration_seconds": payload.video_duration_seconds,
        }
        try:
            res = supabase.table("provider_posts").insert({**row, **extra}).execute()
        except Exception as col_err:
            # phase30 SQL not run yet: save the cover photo only so posting still works
            logging.warning(f"create_feed_post: new columns unavailable ({col_err}); saving cover only")
            if payload.media_type == "video":
                raise HTTPException(status_code=503, detail="Video posts need the latest database update (phase30).")
            res = supabase.table("provider_posts").insert(row).execute()
        if not res.data:
            raise HTTPException(status_code=500, detail="Failed to create post")
        return _enrich_post(res.data[0], viewer_auth_id=auth_id)
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"create_feed_post failed: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to create post: {e}")


@api_router.get("/feed/posts")
def list_feed_posts(
    limit: int = Query(20, ge=1, le=100),
    offset: int = Query(0, ge=0),
    auth_id: Optional[str] = Query(None, description="Viewer auth_id (used to compute liked_by_me)"),
    provider_id: Optional[int] = Query(None, description="Filter to a single provider"),
):
    """Public feed listing, newest first. Inactive posts excluded."""
    logging.info("[route-entered] GET /api/feed/posts limit=%s offset=%s provider_id=%s", limit, offset, provider_id)
    _require_feed_tables()
    try:
        q = supabase.table("provider_posts").select("*", count="exact").eq("is_active", True)
        if provider_id is not None:
            q = q.eq("provider_id", provider_id)
        q = q.order("created_at", desc=True).range(offset, offset + limit - 1)
        res = q.execute()
        posts = res.data or []
        enriched = _enrich_posts(posts, viewer_auth_id=auth_id)
        return {
            "posts": enriched,
            "total": res.count if res.count is not None else len(enriched),
            "limit": limit,
            "offset": offset,
        }
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"list_feed_posts failed: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to list posts: {e}")


@api_router.get("/feed/sponsored")
def list_sponsored_posts(
    limit: int = Query(3, ge=1, le=10),
    auth_id: Optional[str] = Query(None),
):
    """Currently boosted posts (full post objects) to mix into the feed. Clients label them 'Sponsored'."""
    import random
    try:
        now = datetime.now(timezone.utc).isoformat()
        promos = (
            supabase.table("promotions").select("id, target_id")
            .eq("status", "active").eq("target_type", "post").lte("starts_at", now).gt("ends_at", now)
            .limit(50).execute().data or []
        )
        random.shuffle(promos)
        out = []
        for pr in promos:
            rows = supabase.table("provider_posts").select("*").eq("id", pr["target_id"]).eq("is_active", True).limit(1).execute().data or []
            if rows:
                post = _enrich_posts(rows, viewer_auth_id=auth_id)[0]
                post["sponsored"] = True
                post["promotion_id"] = pr["id"]
                out.append(post)
            if len(out) >= limit:
                break
        return {"posts": out}
    except Exception as e:
        logging.warning(f"list_sponsored_posts failed: {e}")
        return {"posts": []}


@api_router.get("/feed/posts/by-provider/{provider_id}")
def list_feed_posts_by_provider(
    provider_id: int,
    limit: int = Query(20, ge=1, le=100),
    offset: int = Query(0, ge=0),
    auth_id: Optional[str] = Query(None),
):
    """Posts for a single provider (for the portfolio section on profile)."""
    _require_feed_tables()
    try:
        res = supabase.table("provider_posts").select("*", count="exact").eq(
            "provider_id", provider_id
        ).eq("is_active", True).order("created_at", desc=True).range(
            offset, offset + limit - 1
        ).execute()
        posts = res.data or []
        enriched = _enrich_posts(posts, viewer_auth_id=auth_id)
        return {
            "posts": enriched,
            "total": res.count if res.count is not None else len(enriched),
            "limit": limit,
            "offset": offset,
        }
    except Exception as e:
        logging.error(f"list_feed_posts_by_provider failed: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to list posts: {e}")


@api_router.get("/feed/posts/{post_id}")
def get_feed_post(
    post_id: int,
    auth_id: Optional[str] = Query(None)
):
    _require_feed_tables()
    try:
        res = supabase.table("provider_posts").select("*").eq("id", post_id).limit(1).execute()
        if not res.data:
            raise HTTPException(status_code=404, detail="Post not found")
        post = res.data[0]
        if not post.get("is_active", True):
            raise HTTPException(status_code=404, detail="Post not found")
        return _enrich_post(post, viewer_auth_id=auth_id)
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"get_feed_post failed: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to get post: {e}")


def _get_active_feed_post(post_id: int) -> dict:
    _require_feed_tables()
    result = supabase.table("provider_posts").select("*").eq("id", post_id).limit(1).execute()
    if not result.data or not result.data[0].get("is_active", True):
        raise HTTPException(status_code=404, detail="Post not found")
    return result.data[0]


@api_router.get("/feed/posts/{post_id}/comments")
def list_feed_post_comments(
    post_id: int,
    limit: int = Query(20, ge=1, le=100),
    offset: int = Query(0, ge=0),
):
    """List comments for an active feed post, oldest first within a page."""
    _get_active_feed_post(post_id)
    if not check_table_exists("provider_post_comments"):
        raise HTTPException(status_code=503, detail="Feed comments service not provisioned")
    try:
        result = supabase.table("provider_post_comments").select("*", count="exact").eq(
            "post_id", post_id
        ).order("created_at").range(offset, offset + limit - 1).execute()
        comments = result.data or []
        author_ids = list({row.get("author_auth_id") for row in comments if row.get("author_auth_id")})
        names = {}
        if author_ids:
            users = supabase.table("users").select("auth_id,name").in_("auth_id", author_ids).execute()
            names = {row["auth_id"]: row.get("name") or "Anonymous" for row in (users.data or [])}
        for comment in comments:
            comment["author_name"] = names.get(comment.get("author_auth_id"), "Anonymous")
        return {"post_id": post_id, "comments": comments, "total": result.count or 0, "limit": limit, "offset": offset}
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"list_feed_post_comments failed: {e}")
        raise HTTPException(status_code=500, detail="Failed to list post comments")


@api_router.post("/feed/posts/{post_id}/comments", status_code=status.HTTP_201_CREATED)
async def create_feed_post_comment(
    post_id: int,
    payload: FeedCommentCreate,
    auth_id: Optional[str] = Query(None, description="Comment author auth_id (UUID)"),
):
    """Create a comment for an active feed post."""
    _get_active_feed_post(post_id)
    if not auth_id:
        raise HTTPException(status_code=401, detail="Comment author auth_id is required")
    author = await _get_user_by_auth_id(auth_id)
    if not author:
        raise HTTPException(status_code=401, detail="Valid author auth_id is required")
    content = payload.content.strip()
    if not content:
        raise HTTPException(status_code=400, detail="Comment content is required")
    if not check_table_exists("provider_post_comments"):
        raise HTTPException(status_code=503, detail="Feed comments service not provisioned")
    try:
        result = supabase.table("provider_post_comments").insert({
            "post_id": post_id,
            "author_auth_id": auth_id,
            "content": content,
        }).execute()
        if not result.data:
            raise HTTPException(status_code=500, detail="Failed to create comment")
        try:
            post = supabase.table("provider_posts").select("comments_count").eq("id", post_id).limit(1).execute()
            count = (post.data[0].get("comments_count") or 0) + 1 if post.data else 1
            supabase.table("provider_posts").update({"comments_count": count}).eq("id", post_id).execute()
        except Exception as count_error:
            logging.warning(f"comments_count update failed for post {post_id}: {count_error}")
        comment = result.data[0]
        comment["author_name"] = author.get("name") or "Anonymous"
        return comment
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"create_feed_post_comment failed: {e}")
        raise HTTPException(status_code=500, detail="Failed to create comment")


@api_router.put("/feed/posts/{post_id}")
def update_feed_post(
    post_id: int,
    payload: FeedPostUpdate,
    auth_id: str = Query(..., description="Owner auth_id (UUID)")
):
    """Update caption / soft-delete (is_active=False). Owner only."""
    _require_feed_tables()
    res = supabase.table("provider_posts").select("*").eq("id", post_id).limit(1).execute()
    if not res.data:
        raise HTTPException(status_code=404, detail="Post not found")
    post = res.data[0]
    if post.get("provider_auth_id") != auth_id:
        raise HTTPException(status_code=403, detail="You do not own this post")
    try:
        update_data = {k: v for k, v in payload.dict(exclude_unset=True).items()}
        if not update_data:
            return _enrich_post(post, viewer_auth_id=auth_id)
        upd = supabase.table("provider_posts").update(update_data).eq("id", post_id).execute()
        if not upd.data:
            raise HTTPException(status_code=500, detail="Failed to update post")
        return _enrich_post(upd.data[0], viewer_auth_id=auth_id)
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"update_feed_post failed: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to update post: {e}")


@api_router.delete("/feed/posts/{post_id}")
def delete_feed_post(
    post_id: int,
    auth_id: str = Query(..., description="Owner auth_id (UUID)"),
    hard: bool = Query(False)
):
    """Soft-delete by default (is_active=False). Pass hard=true to fully delete."""
    _require_feed_tables()
    res = supabase.table("provider_posts").select("*").eq("id", post_id).limit(1).execute()
    if not res.data:
        raise HTTPException(status_code=404, detail="Post not found")
    post = res.data[0]
    if post.get("provider_auth_id") != auth_id:
        raise HTTPException(status_code=403, detail="You do not own this post")
    try:
        if hard:
            # Cleanup likes first (no FK constraint, but keeps things tidy)
            try:
                supabase.table("provider_post_likes").delete().eq("post_id", post_id).execute()
            except Exception:
                pass
            supabase.table("provider_posts").delete().eq("id", post_id).execute()
            return {"success": True, "hard_deleted": True}
        supabase.table("provider_posts").update({"is_active": False}).eq("id", post_id).execute()
        return {"success": True, "hard_deleted": False}
    except Exception as e:
        logging.error(f"delete_feed_post failed: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to delete post: {e}")


@api_router.post("/feed/posts/{post_id}/like")
def like_feed_post(
    post_id: int,
    auth_id: str = Query(..., description="Liker auth_id (UUID)")
):
    """Like a post. Idempotent — repeated calls keep state at 'liked' without
    inflating the count."""
    _require_feed_tables()
    if not check_table_exists("provider_post_likes"):
        raise HTTPException(status_code=503, detail="provider_post_likes table missing - run migration.")

    # Validate post exists & active
    post_res = supabase.table("provider_posts").select("id, likes_count, is_active").eq("id", post_id).limit(1).execute()
    if not post_res.data:
        raise HTTPException(status_code=404, detail="Post not found")
    post = post_res.data[0]
    if not post.get("is_active", True):
        raise HTTPException(status_code=404, detail="Post not found")

    try:
        # Idempotency check
        existing = supabase.table("provider_post_likes").select("id").eq(
            "post_id", post_id
        ).eq("user_auth_id", auth_id).limit(1).execute()
        if existing.data:
            return {
                "liked": True,
                "post_id": post_id,
                "likes_count": post.get("likes_count", 0),
                "already": True,
            }

        # Insert like (unique index will prevent dupes under race)
        try:
            supabase.table("provider_post_likes").insert({
                "post_id": post_id,
                "user_auth_id": auth_id,
            }).execute()
        except Exception as ex:
            # Duplicate (unique violation) → treat as already liked
            if "duplicate" in str(ex).lower() or "unique" in str(ex).lower() or "23505" in str(ex):
                return {
                    "liked": True,
                    "post_id": post_id,
                    "likes_count": post.get("likes_count", 0),
                    "already": True,
                }
            raise

        # Increment counter (best-effort)
        new_count = (post.get("likes_count") or 0) + 1
        try:
            supabase.table("provider_posts").update({"likes_count": new_count}).eq("id", post_id).execute()
        except Exception as ex:
            logging.warning(f"likes_count update failed for post {post_id}: {ex}")
        return {"liked": True, "post_id": post_id, "likes_count": new_count, "already": False}
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"like_feed_post failed: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to like post: {e}")


@api_router.delete("/feed/posts/{post_id}/like")
def unlike_feed_post(
    post_id: int,
    auth_id: str = Query(..., description="Liker auth_id (UUID)")
):
    """Remove a like. Idempotent — returns liked=False whether or not a like existed."""
    _require_feed_tables()
    if not check_table_exists("provider_post_likes"):
        raise HTTPException(status_code=503, detail="provider_post_likes table missing - run migration.")

    try:
        existing = supabase.table("provider_post_likes").select("id").eq(
            "post_id", post_id
        ).eq("user_auth_id", auth_id).limit(1).execute()
        if not existing.data:
            # Already not liked
            post_res = supabase.table("provider_posts").select("likes_count").eq("id", post_id).limit(1).execute()
            cnt = (post_res.data or [{}])[0].get("likes_count", 0) if post_res.data else 0
            return {"liked": False, "post_id": post_id, "likes_count": cnt, "already": True}

        supabase.table("provider_post_likes").delete().eq(
            "post_id", post_id
        ).eq("user_auth_id", auth_id).execute()

        # Decrement counter (best-effort, never below 0)
        post_res = supabase.table("provider_posts").select("likes_count").eq("id", post_id).limit(1).execute()
        if post_res.data:
            cnt = max(0, (post_res.data[0].get("likes_count") or 0) - 1)
            try:
                supabase.table("provider_posts").update({"likes_count": cnt}).eq("id", post_id).execute()
            except Exception:
                pass
        else:
            cnt = 0
        return {"liked": False, "post_id": post_id, "likes_count": cnt, "already": False}
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"unlike_feed_post failed: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to unlike post: {e}")


# ====================================================================
# END PHASE 4 - SOCIAL FEED LITE
# ====================================================================


# ====================================================================
# PHASE 4 - ADMIN DASHBOARD FOUNDATION
# ====================================================================
# Lightweight operational admin endpoints. Protected by X-ADMIN-KEY header
# (same as existing admin/withdrawals endpoints). All endpoints degrade
# gracefully if optional tables are missing.
# ====================================================================

def _require_admin_key(x_admin_key: Optional[str]):
    admin_key = os.environ.get("ADMIN_DASH_KEY")
    if not admin_key:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Admin service not configured. ADMIN_DASH_KEY is missing."
        )
    if not x_admin_key or x_admin_key != admin_key:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or missing admin key"
        )


class AdminModerationAction(BaseModel):
    action: str
    reason: Optional[str] = None


def _enrich_admin_booking_people(items):
    """Resolve booking people through the auth and stylist relationships."""
    provider_refs = {get_booking_provider_uuid(item) for item in items if get_booking_provider_uuid(item)}
    customer_refs = {item.get("customer_auth_id") for item in items if item.get("customer_auth_id")}
    name_map = {}
    try:
        users = supabase.table("users").select("id,auth_id,name").in_("auth_id", list(provider_refs | customer_refs)).execute().data or []
        for user in users:
            if user.get("name"):
                name_map[str(user.get("id"))] = user["name"]
                name_map[str(user.get("auth_id"))] = user["name"]
    except Exception:
        pass
    if provider_refs and check_table_exists("stylists"):
        try:
            stylists = supabase.table("stylists").select("id,user_id,auth_id,name,business_name").in_("auth_id", list(provider_refs)).execute().data or []
            for stylist in stylists:
                name = stylist.get("business_name") or stylist.get("name")
                if name:
                    for ref in (stylist.get("id"), stylist.get("user_id"), stylist.get("auth_id")):
                        if ref is not None:
                            name_map[str(ref)] = name
        except Exception:
            pass
    return [{
        **item,
        "provider_name": name_map.get(str(get_booking_provider_uuid(item))),
        "customer_name": name_map.get(str(item.get("customer_auth_id"))),
    } for item in items]


def _admin_log(account_type: str, auth_id: str, action: str, reason: Optional[str] = None):
    if not check_table_exists("admin_logs"):
        return
    try:
        supabase.table("admin_logs").insert({
            "admin_identifier": "admin_dashboard",
            "affected_account_type": account_type,
            "affected_account_auth_id": auth_id,
            "action": action,
            "reason": reason,
        }).execute()
    except Exception as exc:
        logging.warning(f"Failed to write admin moderation log: {exc}")


def _safe_count(table: str, filters: Optional[List[tuple]] = None) -> int:
    """Return COUNT of rows in `table`. Returns 0 if table missing or any error."""
    try:
        if not check_table_exists(table):
            return 0
        q = supabase.table(table).select("id", count="exact").limit(1)
        if filters:
            for col, val in filters:
                q = q.eq(col, val)
        res = q.execute()
        return res.count or 0
    except Exception as ex:
        logging.warning(f"_safe_count({table}) failed: {ex}")
        return 0


def _safe_sum_amount(table: str, column: str, filters: Optional[List[tuple]] = None) -> float:
    """Sum a numeric column with eq filters. 0.0 on any error."""
    try:
        if not check_table_exists(table):
            return 0.0
        q = supabase.table(table).select(column)
        if filters:
            for col, val in filters:
                q = q.eq(col, val)
        res = q.execute()
        total = 0.0
        for row in (res.data or []):
            v = row.get(column)
            if v is None:
                continue
            try:
                total += float(v)
            except Exception:
                continue
        return round(total, 2)
    except Exception as ex:
        logging.warning(f"_safe_sum_amount({table}.{column}) failed: {ex}")
        return 0.0


@api_router.get("/admin/stats")
def admin_stats(
    x_admin_key: str = Header(None, alias="X-ADMIN-KEY")
):
    """High-level platform stats for the admin dashboard."""
    _require_admin_key(x_admin_key)

    total_users = _safe_count("users")
    total_providers = _safe_count("users", filters=[("role", "stylist")])
    total_bookings = _safe_count("bookings")
    completed_bookings = _safe_count("bookings", filters=[("status", "completed")])
    pending_bookings = _safe_count("bookings", filters=[("status", "pending")])
    confirmed_bookings = _safe_count("bookings", filters=[("status", "confirmed")])
    canceled_bookings = _safe_count("bookings", filters=[("status", "canceled")])
    pending_withdrawals = _safe_count("withdrawal_requests", filters=[("status", "pending")])

    # Total escrow held = sum of wallets.escrow_balance (provider side)
    total_escrow = _safe_sum_amount("wallets", "escrow_balance")
    total_available = _safe_sum_amount("wallets", "available_balance")

    # Pending withdrawal amount (best-effort, treats missing column as 0)
    pending_withdrawal_amount = _safe_sum_amount(
        "withdrawal_requests", "amount", filters=[("status", "pending")]
    )

    # Feed metrics (lite, only if migration applied)
    total_posts = _safe_count("provider_posts", filters=[("is_active", True)])

    # Reviews (only if Phase 3 migration applied)
    total_reviews = _safe_count("reviews")

    return {
        "users": {
            "total": total_users,
            "providers": total_providers,
            "customers": max(0, total_users - total_providers),
        },
        "bookings": {
            "total": total_bookings,
            "pending": pending_bookings,
            "confirmed": confirmed_bookings,
            "completed": completed_bookings,
            "canceled": canceled_bookings,
        },
        "wallets": {
            "total_escrow": total_escrow,
            "total_available": total_available,
        },
        "withdrawals": {
            "pending_count": pending_withdrawals,
            "pending_amount": pending_withdrawal_amount,
        },
        "feed": {
            "total_active_posts": total_posts,
        },
        "reviews": {
            "total": total_reviews,
        },
    }


@api_router.get("/admin/recent-bookings")
def admin_recent_bookings(
    x_admin_key: str = Header(None, alias="X-ADMIN-KEY"),
    limit: int = Query(20, ge=1, le=100),
    status_filter: Optional[str] = Query(None, alias="status"),
):
    """Most recent bookings with light enrichment (provider+customer display names)."""
    _require_admin_key(x_admin_key)
    if not check_table_exists("bookings"):
        return {"bookings": [], "total": 0}

    try:
        q = supabase.table("bookings").select("*", count="exact")
        if status_filter:
            q = q.eq("status", status_filter)
        res = q.order("created_at", desc=True).limit(limit).execute()
        items = res.data or []

        # Light enrichment: fetch user names by auth_id in bulk
        auth_ids = set()
        for b in items:
            if b.get("provider_auth_id"):
                auth_ids.add(b["provider_auth_id"])
            if b.get("customer_auth_id"):
                auth_ids.add(b["customer_auth_id"])
        name_map = {}
        if auth_ids:
            try:
                u_res = supabase.table("users").select("auth_id, name").in_(
                    "auth_id", list(auth_ids)
                ).execute()
                for u in (u_res.data or []):
                    name_map[u["auth_id"]] = u.get("name")
            except Exception:
                pass
        out = _enrich_admin_booking_people(items)
        return {"bookings": out, "total": res.count or len(out)}
    except Exception as e:
        logging.error(f"admin_recent_bookings failed: {e}")
        raise HTTPException(status_code=500, detail=f"Failed: {e}")


@api_router.get("/admin/recent-payments")
def admin_recent_payments(
    x_admin_key: str = Header(None, alias="X-ADMIN-KEY"),
    limit: int = Query(20, ge=1, le=100),
):
    """Most recent payments (wallet top-ups + booking payments)."""
    _require_admin_key(x_admin_key)
    if not check_table_exists("payments"):
        return {"payments": [], "total": 0, "note": "payments table not present"}
    try:
        res = supabase.table("payments").select("*", count="exact").order(
            "created_at", desc=True
        ).limit(limit).execute()
        return {"payments": res.data or [], "total": res.count or len(res.data or [])}
    except Exception as e:
        logging.error(f"admin_recent_payments failed: {e}")
        raise HTTPException(status_code=500, detail=f"Failed: {e}")


@api_router.get("/admin/feed-posts")
def admin_list_feed_posts(
    status_filter: Optional[str] = Query("all", alias="status_filter", description="Filter by active/inactive/all"),
    limit: int = Query(100, ge=1, le=200),
    offset: int = Query(0, ge=0),
    x_admin_key: str = Header(None, alias="X-ADMIN-KEY"),
):
    """Admin: list social feed posts for moderation."""
    _require_admin_key(x_admin_key)
    _require_feed_tables()
    if status_filter not in {"all", "active", "inactive"}:
        raise HTTPException(status_code=400, detail="status_filter must be one of ['all', 'active', 'inactive']")
    try:
        q = supabase.table("provider_posts").select("*", count="exact").order("created_at", desc=True).range(offset, offset + limit - 1)
        if status_filter == "active":
            q = q.eq("is_active", True)
        elif status_filter == "inactive":
            q = q.eq("is_active", False)
        res = q.execute()
        posts = res.data or []
        enriched = [_enrich_post(p) for p in posts]
        return {"posts": enriched, "total": res.count or len(enriched), "limit": limit, "offset": offset}
    except Exception as e:
        logging.error(f"admin_feed_posts failed: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to list feed posts: {e}")


@api_router.put("/admin/feed-posts/{post_id}")
def admin_update_feed_post(
    post_id: int,
    body: FeedPostUpdate,
    x_admin_key: str = Header(None, alias="X-ADMIN-KEY"),
):
    """Admin: update feed post moderation fields."""
    _require_admin_key(x_admin_key)
    _require_feed_tables()
    res = supabase.table("provider_posts").select("*").eq("id", post_id).limit(1).execute()
    if not res.data:
        raise HTTPException(status_code=404, detail="Feed post not found")
    update_data = {k: v for k, v in body.dict(exclude_unset=True).items()}
    if not update_data:
        raise HTTPException(status_code=400, detail="Nothing to update")
    try:
        updated = supabase.table("provider_posts").update(update_data).eq("id", post_id).execute()
        if not updated.data:
            raise HTTPException(status_code=500, detail="Failed to update feed post")
        return _enrich_post(updated.data[0])
    except Exception as e:
        logging.error(f"admin_update_feed_post failed: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to update feed post: {e}")


@api_router.get("/admin/shop-services")
def admin_list_shop_services(
    status_filter: Optional[str] = Query("all", alias="status_filter", description="Filter by active/inactive/all"),
    limit: int = Query(100, ge=1, le=200),
    offset: int = Query(0, ge=0),
    x_admin_key: str = Header(None, alias="X-ADMIN-KEY"),
):
    """Admin: list marketplace products for shop moderation (reads from `products`)."""
    _require_admin_key(x_admin_key)
    if not check_table_exists("products"):
        raise HTTPException(status_code=503, detail="Products table not provisioned.")
    if status_filter not in {"all", "active", "inactive"}:
        raise HTTPException(status_code=400, detail="status_filter must be one of ['all', 'active', 'inactive']")
    try:
        res = supabase.table("products").select("*", count="exact").order("id", desc=True).range(offset, offset + limit - 1).execute()
        products = [parse_product_record(item) for item in (res.data or [])]
        if status_filter == "active":
            products = [p for p in products if p["is_active"]]
        elif status_filter == "inactive":
            products = [p for p in products if not p["is_active"]]

        seller_ids = [p["seller_id"] for p in products if p.get("seller_id")]
        seller_names = {}
        if seller_ids:
            try:
                users_res = supabase.table("users").select("id,name").in_("id", seller_ids).execute()
                for u in (users_res.data or []):
                    seller_names[u["id"]] = u.get("name")
            except Exception:
                pass

        enriched = [
            {
                **p,
                "seller_name": seller_names.get(p.get("seller_id")) or None,
            }
            for p in products
        ]
        return {"services": enriched, "total": res.count or len(enriched), "limit": limit, "offset": offset}
    except Exception as e:
        logging.error(f"admin_shop_services failed: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to list shop services: {e}")


@api_router.put("/admin/shop-services/{service_id}")
def admin_update_shop_service(
    service_id: int,
    body: ShopServiceAdminUpdate,
    x_admin_key: str = Header(None, alias="X-ADMIN-KEY"),
):
    """Admin: update marketplace product metadata or perform moderation actions (approve/hide/etc)."""
    _require_admin_key(x_admin_key)
    if not check_table_exists("products"):
        raise HTTPException(status_code=503, detail="Products table not provisioned.")
    existing = supabase.table("products").select("*").eq("id", service_id).limit(1).execute()
    if not existing.data:
        raise HTTPException(status_code=404, detail="Product not found")
    current = parse_product_record(existing.data[0])
    update_data = {}

    # Administrative action shortcuts
    if body.action:
        act = body.action.lower()
        if act == "approve":
            update_data["approved"] = True
        elif act == "unapprove":
            update_data["approved"] = False
        elif act == "hide":
            update_data["approved"] = False
        elif act == "restore":
            update_data["approved"] = True
        else:
            raise HTTPException(status_code=400, detail="Unknown action")

    # Field updates
    if body.price is not None:
        update_data["price"] = body.price
    if body.description is not None:
        update_data["description"] = body.description
    if body.stock is not None:
        update_data["stock"] = body.stock
    if body.is_active is not None:
        update_data["approved"] = body.is_active

    if not update_data:
        raise HTTPException(status_code=400, detail="Nothing to update")

    try:
        updated = supabase.table("products").update(update_data).eq("id", service_id).execute()
        if not updated.data:
            raise HTTPException(status_code=500, detail="Failed to update product")
        return parse_product_record(updated.data[0])
    except Exception as e:
        logging.error(f"admin_update_shop_service failed: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to update shop service: {e}")


@api_router.get("/shop/products/{product_id}/reviews")
def get_shop_product_reviews(product_id: int):
    """Get product reviews for a shop product."""
    _require_products_table()
    _require_shop_review_table()

    product_response = supabase.table("products").select("id").eq("id", product_id).limit(1).execute()
    if not product_response.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Product not found")

    try:
        review_response = supabase.table("shop_reviews").select("*").eq("product_id", product_id).order("created_at", desc=True).execute()
        reviews = [parse_shop_review(item) for item in (review_response.data or [])]
        reviewer_ids = [r["reviewer_auth_id"] for r in reviews if r.get("reviewer_auth_id")]
        reviewer_names = {}
        if reviewer_ids:
            users_response = supabase.table("users").select("auth_id, name").in_("auth_id", reviewer_ids).execute()
            for u in (users_response.data or []):
                reviewer_names[u["auth_id"]] = u.get("name") or "Anonymous"

        for review in reviews:
            review["reviewer_name"] = reviewer_names.get(review.get("reviewer_auth_id"), "Anonymous")

        total_reviews = len(reviews)
        avg_rating = round(sum(r.get("rating", 0) for r in reviews) / total_reviews, 1) if total_reviews else 0

        return {
            "product_id": product_id,
            "reviews": reviews,
            "total_reviews": total_reviews,
            "avg_rating": avg_rating,
        }
    except Exception as e:
        logging.error(f"Failed to fetch shop product reviews: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to fetch product reviews: {e}")


@api_router.post("/shop/products/{product_id}/reviews", status_code=status.HTTP_201_CREATED)
def create_shop_product_review(
    product_id: int,
    review: ShopReviewCreate,
    auth_id: str = Query(..., description="Reviewer's auth_id (UUID)")
):
    """Create a review for a shop product."""
    _require_products_table()
    _require_shop_review_table()

    product_response = supabase.table("products").select("id").eq("id", product_id).limit(1).execute()
    if not product_response.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Product not found")

    try:
        insert_data = {
            "product_id": product_id,
            "reviewer_auth_id": auth_id,
            "rating": review.rating,
            "comment": review.comment,
            "created_at": datetime.utcnow().isoformat(),
        }
        result = supabase.table("shop_reviews").insert(insert_data).execute()
        if not result.data:
            raise HTTPException(status_code=500, detail="Failed to create review")
        return parse_shop_review(result.data[0])
    except Exception as e:
        if "duplicate" in str(e).lower() or "unique" in str(e).lower() or "23505" in str(e):
            raise HTTPException(status_code=409, detail="You have already reviewed this product")
        logging.error(f"Failed to create shop review: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to create review: {e}")


@api_router.patch("/shop/products/{product_id}/reviews/{review_id}")
def update_shop_product_review(
    product_id: int,
    review_id: int,
    review_update: ShopReviewUpdate,
    auth_id: str = Query(..., description="Reviewer's auth_id (UUID)")
):
    """Update a shop product review."""
    _require_products_table()
    _require_shop_review_table()

    existing_response = supabase.table("shop_reviews").select("*").eq("id", review_id).limit(1).execute()
    if not existing_response.data:
        raise HTTPException(status_code=404, detail="Review not found")

    existing = existing_response.data[0]
    if existing.get("product_id") != product_id:
        raise HTTPException(status_code=400, detail="Review does not belong to the specified product")
    if existing.get("reviewer_auth_id") != auth_id:
        raise HTTPException(status_code=403, detail="You can only update your own review")

    update_data = {}
    if review_update.rating is not None:
        update_data["rating"] = review_update.rating
    if review_update.comment is not None:
        update_data["comment"] = review_update.comment
    if update_data:
        update_data["updated_at"] = datetime.utcnow().isoformat()

    if not update_data:
        return parse_shop_review(existing)

    try:
        updated = supabase.table("shop_reviews").update(update_data).eq("id", review_id).execute()
        if not updated.data:
            raise HTTPException(status_code=500, detail="Failed to update review")
        return parse_shop_review(updated.data[0])
    except Exception as e:
        logging.error(f"Failed to update shop review: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to update review: {e}")


@api_router.delete("/shop/products/{product_id}/reviews/{review_id}")
def delete_shop_product_review(
    product_id: int,
    review_id: int,
    auth_id: str = Query(..., description="Reviewer's auth_id (UUID)")
):
    """Delete a shop product review."""
    _require_products_table()
    _require_shop_review_table()

    existing_response = supabase.table("shop_reviews").select("*").eq("id", review_id).limit(1).execute()
    if not existing_response.data:
        raise HTTPException(status_code=404, detail="Review not found")

    existing = existing_response.data[0]
    if existing.get("product_id") != product_id:
        raise HTTPException(status_code=400, detail="Review does not belong to the specified product")
    if existing.get("reviewer_auth_id") != auth_id:
        raise HTTPException(status_code=403, detail="You can only delete your own review")

    try:
        supabase.table("shop_reviews").delete().eq("id", review_id).execute()
        return {"success": True, "review_id": review_id}
    except Exception as e:
        logging.error(f"Failed to delete shop review: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to delete review: {e}")


async def _notify_shop_order(order_id: int, event: str, status_value: Optional[str] = None) -> None:
    """Tell the buyer and the seller(s) about a shop order. Never raises."""
    try:
        order_rows = supabase.table("shop_orders").select("id, customer_auth_id, total_amount, guest_email, access_token").eq("id", order_id).limit(1).execute().data or []
        if not order_rows:
            return
        order = order_rows[0]
        items = supabase.table("shop_order_items").select("product_id").eq("order_id", order_id).execute().data or []
        product_ids = sorted({i["product_id"] for i in items if i.get("product_id") is not None})
        seller_ids: set = set()
        if product_ids:
            products = supabase.table("products").select("id, stylist_auth_id").in_("id", product_ids).execute().data or []
            seller_ids = {p["stylist_auth_id"] for p in products if p.get("stylist_auth_id")}
        customer = order.get("customer_auth_id")
        seller_ids.discard(customer)
        meta = {"order_id": order_id}
        seller_meta = {"order_id": order_id, "route": "/(provider)/orders"}
        if event == "paid":
            try:
                from dropship_routes import alert_new_dropship_order
                alert_new_dropship_order(supabase, order_id)
            except Exception as exc:  # noqa: BLE001
                logging.warning("dropship alert skipped: %s", exc)
        if event == "placed":
            if customer:
                await create_notification(customer, "shop_order", "Order placed", f"Your order #{order_id} has been placed.", metadata=meta)
        elif event == "paid" and not customer and order.get("guest_email"):
            _email_guest_order(order, f"Order #{order_id} confirmed", "Payment received",
                               f"Thanks for your order #{order_id}. The seller will prepare it for delivery. Use the button below to track it.",
                               idempotency_key=f"shop-paid-{order_id}")
            for seller in seller_ids:
                await create_notification(seller, "shop_order", "New order", f"You have a new paid order #{order_id} to fulfil.", metadata=seller_meta)
        elif event == "status" and not customer and order.get("guest_email"):
            _email_guest_order(order, f"Order #{order_id} update", "Order update", f"Your order #{order_id} is now {status_value}.",
                               idempotency_key=f"shop-status-{order_id}-{status_value}")
        elif event == "paid":
            if customer:
                await create_notification(customer, "shop_order", "Payment received", f"Payment for order #{order_id} was successful.", metadata=meta)
            for seller in seller_ids:
                await create_notification(seller, "shop_order", "New order", f"You have a new paid order #{order_id} to fulfil.", actor_auth_id=customer, metadata=seller_meta)
        elif event == "status" and status_value == "refund_requested":
            for seller in seller_ids:
                await create_notification(seller, "shop_order", "Refund requested", f"The buyer of order #{order_id} asked for a refund. Open the order and mark it Refunded, or contact the buyer.", actor_auth_id=customer, metadata=seller_meta)
            if customer:
                await create_notification(customer, "shop_order", "Refund requested", f"Your refund request for order #{order_id} was sent to the seller.", metadata=meta)
        elif event == "status" and status_value and customer:
            label = {"refunded": "refunded"}.get(status_value, status_value.replace("_", " "))
            await create_notification(customer, "shop_order", "Order update", f"Your order #{order_id} is now {label}.", metadata=meta)
    except Exception as e:
        logging.warning(f"[shop-order-notify] {event} for order {order_id} failed: {e}")


def _insert_order_item(row: dict) -> None:
    """Insert an order line; if the newer columns (listing_id, bundle_id) are not in the database yet, save without them."""
    try:
        supabase.table("shop_order_items").insert(row).execute()
    except Exception:
        slim = {k: v for k, v in row.items() if k not in ("listing_id", "bundle_id")}
        if slim == row:
            raise
        supabase.table("shop_order_items").insert(slim).execute()


def _expand_bundles(lines, buyer_auth_id):
    """Order lines for bundles in a cart (see shop_bundle_routes). Empty when there are none."""
    if not lines:
        return []
    from shop_bundle_routes import make_helpers
    return make_helpers(supabase, parse_product_record)[1](lines, buyer_auth_id)


@api_router.post("/shop/orders", status_code=status.HTTP_201_CREATED)
async def create_shop_order(order: ShopOrderCreate):
    """Create a new shop order."""
    _require_products_table()
    _require_shop_order_tables()

    if not order.items and not order.bundles:
        raise HTTPException(status_code=400, detail="Order must include at least one item")

    # Validate customer exists
    user_response = supabase.table("users").select("auth_id").eq("auth_id", order.customer_auth_id).limit(1).execute()
    if not user_response.data:
        raise HTTPException(status_code=404, detail="Customer not found")

    total_amount = 0.0
    items_data = []
    for item in order.items:
        product_response = supabase.table("products").select("*").eq("id", item.product_id).limit(1).execute()
        if not product_response.data:
            raise HTTPException(status_code=404, detail=f"Product {item.product_id} not found")
        product = parse_product_record(product_response.data[0])
        if not product.get("is_active"):
            raise HTTPException(status_code=400, detail=f"Product {item.product_id} is not available")
        unit_price = product.get("price", 0)
        quantity = item.quantity
        total_price = round(unit_price * quantity, 2)
        total_amount += total_price
        items_data.append({
            "product_id": item.product_id,
            "quantity": quantity,
            "unit_price": unit_price,
            "total_price": total_price,
            **({"listing_id": item.listing_id} if item.listing_id else {}),
        })

    for bl in _expand_bundles(order.bundles, order.customer_auth_id):
        total_amount += bl["total_price"]
        items_data.append(bl)
    from shop_stock import check_available
    check_available(supabase, items_data)
    total_amount = round(total_amount, 2)
    try:
        order_data = {
            "customer_auth_id": order.customer_auth_id,
            "status": "pending",
            "total_amount": total_amount,
            "shipping_address": order.shipping_address,
            "note": order.note,
            "created_at": datetime.utcnow().isoformat(),
            "updated_at": datetime.utcnow().isoformat(),
        }
        order_response = supabase.table("shop_orders").insert(order_data).execute()
        if not order_response.data:
            raise HTTPException(status_code=500, detail="Failed to create shop order")
        created_order = order_response.data[0]
        for item_data in items_data:
            _insert_order_item({
                "order_id": created_order["id"],
                **item_data,
                "created_at": datetime.utcnow().isoformat(),
            })

        await _notify_shop_order(created_order["id"], "placed")
        return _load_shop_order(created_order["id"])
    except Exception as e:
        logging.error(f"Failed to create shop order: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to create shop order: {e}")


# ---------------------------------------------------------------------------
# Guest shop checkout (no account). Order is tracked with a private token that is emailed to the guest.
# ---------------------------------------------------------------------------
class GuestShopOrderCreate(BaseModel):
    guest_name: str = Field(..., min_length=2, max_length=100)
    guest_email: EmailStr
    guest_phone: str = Field(..., min_length=7, max_length=20)
    shipping_address: str = Field(..., min_length=8, max_length=400)
    note: Optional[str] = Field(None, max_length=500)
    items: List[ShopOrderItem] = []
    bundles: List[BundleLine] = []
    callback_url: Optional[str] = None


def _public_app_url() -> str:
    return (os.environ.get("PUBLIC_APP_URL") or "https://app.istylist.online").rstrip("/")


def _guest_order_link(order_id: int, token: str) -> str:
    return f"{_public_app_url()}/shop/guest-order?order={order_id}&t={token}"


def _email_guest_order(order: dict, subject: str, headline: str, body: str, idempotency_key: Optional[str] = None) -> None:
    """Best-effort branded email to a guest buyer with their private tracking link. Never raises."""
    try:
        import email_service
        from email_templates import guest_order_email
        to = order.get("guest_email")
        if not to or not email_service.email_configured():
            return
        link = _guest_order_link(order["id"], order.get("access_token") or "")
        subj, html, text = guest_order_email(subject, headline, body, link)
        email_service.send_email(to, subj, html, text, idempotency_key=idempotency_key)
    except Exception as e:  # noqa: BLE001
        logging.warning(f"[guest-shop] email failed: {type(e).__name__}")


@api_router.post("/shop/guest-orders", status_code=status.HTTP_201_CREATED)
async def create_guest_shop_order(order: GuestShopOrderCreate, request: Request):
    """Create an order for a guest and start the Paystack payment. Amount is computed on the server."""
    _require_products_table()
    _require_shop_order_tables()
    headers = get_paystack_headers()
    if not headers:
        raise HTTPException(status_code=503, detail="Payment gateway not configured.")
    if not order.items and not order.bundles:
        raise HTTPException(status_code=400, detail="Your cart is empty")
    if len(order.items) > 40:
        raise HTTPException(status_code=400, detail="Too many items in one order")
    email = str(order.guest_email).strip().lower()

    # light abuse guard: at most 5 unpaid guest orders per email per hour
    try:
        since = (datetime.utcnow() - timedelta(hours=1)).isoformat()
        recent = supabase.table("shop_orders").select("id").eq("guest_email", email).eq("status", "pending").gte("created_at", since).execute().data or []
        if len(recent) >= 5:
            raise HTTPException(status_code=429, detail="Too many unpaid orders. Please complete a payment or try again later.")
    except HTTPException:
        raise
    except Exception:
        pass

    total_amount = 0.0
    items_data = []
    for item in order.items:
        if item.quantity < 1 or item.quantity > 50:
            raise HTTPException(status_code=400, detail="Invalid quantity")
        pr = supabase.table("products").select("*").eq("id", item.product_id).limit(1).execute()
        if not pr.data:
            raise HTTPException(status_code=404, detail=f"Product {item.product_id} not found")
        product = parse_product_record(pr.data[0])
        if not product.get("is_active"):
            raise HTTPException(status_code=400, detail=f"{product.get('name') or 'A product'} is no longer available")
        unit_price = float(product.get("price", 0) or 0)
        line_total = round(unit_price * item.quantity, 2)
        total_amount += line_total
        items_data.append({"product_id": item.product_id, "quantity": item.quantity, "unit_price": unit_price, "total_price": line_total,
                           **({"listing_id": item.listing_id} if item.listing_id else {})})
    for bl in _expand_bundles(order.bundles, None):
        total_amount += bl["total_price"]
        items_data.append(bl)
    from shop_stock import check_available
    check_available(supabase, items_data)
    total_amount = round(total_amount, 2)
    if total_amount <= 0:
        raise HTTPException(status_code=400, detail="Order total must be greater than zero")

    token = uuid.uuid4().hex + uuid.uuid4().hex[:16]
    now_iso = datetime.utcnow().isoformat()
    address = f"{order.guest_name.strip()}, {order.guest_phone.strip()}, {order.shipping_address.strip()}"
    created = supabase.table("shop_orders").insert({
        "customer_auth_id": None, "status": "pending", "total_amount": total_amount,
        "shipping_address": address, "note": order.note, "guest_email": email,
        "guest_name": order.guest_name.strip(), "guest_phone": order.guest_phone.strip(),
        "access_token": token, "created_at": now_iso, "updated_at": now_iso,
    }).execute()
    if not created.data:
        raise HTTPException(status_code=500, detail="Could not create the order")
    order_row = created.data[0]
    for it in items_data:
        _insert_order_item({"order_id": order_row["id"], **it, "created_at": now_iso})

    reference = f"istylist_shop_order_{uuid.uuid4().hex[:12]}"
    payload = {
        "email": email, "amount": int(round(total_amount * 100)), "reference": reference,
        "metadata": {"purpose": "shop_order", "order_id": order_row["id"], "guest": True},
    }
    if order.callback_url:
        sep = "&" if "?" in order.callback_url else "?"
        payload["callback_url"] = f"{order.callback_url}{sep}order={order_row['id']}&t={token}"
    resp = requests.post("https://api.paystack.co/transaction/initialize", json=payload, headers=headers, timeout=30)
    if resp.status_code != 200 or not resp.json().get("status"):
        logging.error(f"Paystack guest shop init failed: {resp.text}")
        raise HTTPException(status_code=502, detail="Could not start the payment. Please try again.")
    pdata = resp.json()["data"]
    try:
        if check_table_exists("payments"):
            supabase.table("payments").insert({
                "reference": reference, "email": email, "amount": total_amount, "purpose": "shop_order",
                "booking_id": order_row["id"], "status": "pending", "paystack_access_code": pdata.get("access_code"),
                "created_at": now_iso,
            }).execute()
    except Exception as e:
        logging.warning(f"guest shop payment row not saved: {e}")
    return {
        "order_id": order_row["id"], "access_token": token, "total_amount": total_amount,
        "reference": reference, "authorization_url": pdata.get("authorization_url"),
    }


@api_router.get("/shop/guest-orders/{order_id}")
def get_guest_shop_order(order_id: int, t: str = Query(..., min_length=16)):
    """Private order tracking for guests. The token from the confirmation email is the credential."""
    _require_shop_order_tables()
    rows = supabase.table("shop_orders").select("*").eq("id", order_id).limit(1).execute().data or []
    if not rows or not rows[0].get("access_token") or not hmac.compare_digest(str(rows[0]["access_token"]), t):
        raise HTTPException(status_code=404, detail="Order not found")
    o = rows[0]
    items = supabase.table("shop_order_items").select("*").eq("order_id", order_id).execute().data or []
    pids = sorted({i["product_id"] for i in items if i.get("product_id") is not None})
    prods = {}
    if pids:
        for p in supabase.table("products").select("*").in_("id", pids).execute().data or []:
            pp = parse_product_record(p)
            prods[p["id"]] = {"name": pp.get("name"), "image": (pp.get("images") or [None])[0] if isinstance(pp.get("images"), list) else pp.get("image_url")}
    return {
        "id": o["id"], "status": o.get("status"), "total_amount": float(o.get("total_amount") or 0),
        "shipping_address": o.get("shipping_address"), "created_at": o.get("created_at"),
        "guest_email": o.get("guest_email"), "paid": bool(o.get("payment_reference")),
        "items": [{**i, **prods.get(i.get("product_id"), {})} for i in items],
    }


@api_router.patch("/shop/orders/{order_id}")
async def update_shop_order(
    order_id: int,
    order_update: ShopOrderUpdate,
    authorization: Optional[str] = Header(None),
    x_admin_key: Optional[str] = Header(None, alias="X-ADMIN-KEY"),
):
    """Update a shop order. Sellers of the items (or admin) change status; the buyer may only cancel an unpaid order."""
    _require_shop_order_tables()

    existing_response = supabase.table("shop_orders").select("*").eq("id", order_id).limit(1).execute()
    if not existing_response.data:
        raise HTTPException(status_code=404, detail="Shop order not found")

    existing = existing_response.data[0]

    # ---- who is calling? ----
    is_admin = False
    if x_admin_key:
        try:
            _require_admin_key(x_admin_key)
            is_admin = True
        except HTTPException:
            is_admin = False
    caller = None
    if not is_admin:
        from consultation_routes import _current_auth_id
        caller = _current_auth_id(authorization)
    item_rows = supabase.table("shop_order_items").select("product_id").eq("order_id", order_id).execute().data or []
    pids = sorted({i["product_id"] for i in item_rows if i.get("product_id") is not None})
    seller_ids = set()
    if pids:
        seller_ids = {p["stylist_auth_id"] for p in (supabase.table("products").select("id, stylist_auth_id").in_("id", pids).execute().data or []) if p.get("stylist_auth_id")}
    is_seller = bool(caller and caller in seller_ids)
    is_buyer = bool(caller and caller == existing.get("customer_auth_id"))
    if not (is_admin or is_seller or is_buyer):
        raise HTTPException(status_code=403, detail="You are not allowed to change this order")
    if is_buyer and not (is_admin or is_seller):
        asking_refund = order_update.status == "refund_requested" and existing.get("status") in ("confirmed", "processing", "shipped", "delivered")
        if order_update.escalate_refund:
            if not existing.get("refund_declined_at"):
                raise HTTPException(status_code=400, detail="You can ask the platform to review a refund only after the seller has declined it.")
            if existing.get("refund_escalated_at"):
                raise HTTPException(status_code=409, detail="This refund was already sent to the platform for review.")
            note = (order_update.escalation_note or "").strip()
            if len(note) < 5:
                raise HTTPException(status_code=400, detail="Please tell us briefly why you disagree with the seller's decision.")
            buyer = (supabase.table("users").select("name, email").eq("auth_id", caller).limit(1).execute().data or [{}])[0]
            esc_at = datetime.utcnow().isoformat()
            try:
                supabase.table("shop_orders").update({"refund_escalated_at": esc_at, "refund_escalation_note": note, "updated_at": esc_at}).eq("id", order_id).execute()
            except Exception as ee:  # noqa: BLE001
                raise HTTPException(status_code=503, detail=f"Refund review is not available yet (run migration phase61): {ee}")
            try:
                recent = supabase.table("shop_orders").select("id").eq("customer_auth_id", caller).not_.is_("refund_requested_at", "null").gte("refund_requested_at", (datetime.utcnow() - timedelta(days=90)).isoformat()).execute().data or []
                supabase.table("support_tickets").insert({
                    "user_auth_id": caller, "name": buyer.get("name") or "Buyer", "email": buyer.get("email") or "noreply@istylist.app",
                    "category": "payment", "status": "open",
                    "subject": f"Refund review: shop order #{order_id}",
                    "message": f"Buyer disagrees with the seller's refund decision.\nBuyer reason for refund: {existing.get('refund_reason')}\nSeller declined because: {existing.get('refund_decline_reason')}\nBuyer note: {note}\nEvidence photos: {existing.get('refund_evidence_urls') or 'none'}\nRefund requests by this buyer in the last 90 days: {len(recent)}\nOrder total: {existing.get('total_amount')}",
                }).execute()
            except Exception as te:  # noqa: BLE001
                logging.warning("refund escalation ticket failed: %s", te)
            return _load_shop_order(order_id)
        if not asking_refund and (order_update.status not in (None, "canceled") or existing.get("status") != "pending" and (order_update.status or order_update.shipping_address is not None or order_update.note is not None)):
            raise HTTPException(status_code=403, detail="You can only cancel an order that has not been paid yet, or request a refund on a paid one")
        if asking_refund and (order_update.shipping_address is not None or order_update.note is not None):
            raise HTTPException(status_code=403, detail="Only the status can change when requesting a refund")
        if asking_refund:
            if existing.get("refund_requested_at"):
                raise HTTPException(status_code=409, detail="A refund was already requested for this order. It can only be requested once.")
            reason = (order_update.refund_reason or "").strip()
            if len(reason) < 5:
                raise HTTPException(status_code=400, detail="Please tell the seller why you want a refund (at least a few words).")
            for u in (order_update.refund_evidence_urls or []):
                if not str(u).startswith("https://"):
                    raise HTTPException(status_code=400, detail="Evidence photos must be uploaded images.")
            if len(order_update.refund_evidence_urls or []) > 3:
                raise HTTPException(status_code=400, detail="You can attach up to 3 photos.")
            try:
                since = (datetime.utcnow() - timedelta(days=30)).isoformat()
                recent_requests = supabase.table("shop_orders").select("id").eq("customer_auth_id", caller).gte("refund_requested_at", since).execute().data or []
                if len(recent_requests) >= 3:
                    raise HTTPException(status_code=429, detail="You have made several refund requests recently. Please contact support so we can review them with you.")
            except HTTPException:
                raise
            except Exception:  # noqa: BLE001  (refund columns not migrated)
                pass
            now_utc = datetime.utcnow()

            def _ts(v):
                try:
                    return datetime.fromisoformat(str(v).replace("Z", "+00:00")).replace(tzinfo=None)
                except Exception:  # noqa: BLE001
                    return None
            if existing.get("status") == "delivered":
                window = 7
                try:
                    if seller_ids:
                        pref = supabase.table("provider_prefs").select("return_window_days").eq("auth_id", sorted(seller_ids)[0]).limit(1).execute().data or []
                        if pref and pref[0].get("return_window_days"):
                            window = int(pref[0]["return_window_days"])
                except Exception:  # noqa: BLE001
                    pass
                delivered_at = _ts(existing.get("updated_at"))
                if delivered_at and (now_utc - delivered_at).days >= window:
                    raise HTTPException(status_code=400, detail=f"The {window}-day return window for this order has closed.")
            else:
                placed = _ts(existing.get("created_at"))
                if placed and (now_utc - placed).days < 3:
                    raise HTTPException(status_code=400, detail="This order was placed recently. If it hasn't arrived after 3 days you can request a refund; until then, message the seller.")
    if order_update.payment_reference is not None and not is_admin:
        order_update.payment_reference = None

    update_data = {}
    declining = bool(order_update.decline_refund)
    if declining:
        if not (is_admin or is_seller):
            raise HTTPException(status_code=403, detail="Only the seller can decline a refund request")
        if existing.get("status") != "refund_requested":
            raise HTTPException(status_code=400, detail="There is no refund request to decline on this order")
        why = (order_update.decline_reason or "").strip()
        if len(why) < 5:
            raise HTTPException(status_code=400, detail="Please give the buyer a short reason for declining.")
        update_data["status"] = existing.get("status_before_refund") or "delivered"
        update_data["refund_decline_reason"] = why
        update_data["refund_declined_at"] = datetime.utcnow().isoformat()
        order_update.status = None
    if order_update.status is not None:
        allowed_statuses = {"pending", "confirmed", "processing", "shipped", "delivered", "canceled", "returned", "refund_requested", "refunded"}
        if order_update.status not in allowed_statuses:
            raise HTTPException(status_code=400, detail=f"Invalid order status. Must be one of: {', '.join(sorted(allowed_statuses))}")
        update_data["status"] = order_update.status
        if order_update.status == "refund_requested":
            update_data["status_before_refund"] = existing.get("status")
            update_data["refund_reason"] = (order_update.refund_reason or "").strip() or None
            update_data["refund_requested_at"] = datetime.utcnow().isoformat()
            if order_update.refund_evidence_urls:
                update_data["refund_evidence_urls"] = order_update.refund_evidence_urls[:3]
        if order_update.status == "refunded":
            ref = (order_update.refund_transfer_ref or "").strip()
            if len(ref) < 4:
                raise HTTPException(status_code=400, detail="Enter the transfer reference (or receipt number) of the refund you sent, so the buyer and support can verify it.")
            update_data["refund_transfer_ref"] = ref
            update_data["refunded_at"] = datetime.utcnow().isoformat()
    if order_update.shipping_address is not None:
        update_data["shipping_address"] = order_update.shipping_address
    if order_update.payment_reference is not None:
        update_data["payment_reference"] = order_update.payment_reference
    if order_update.note is not None:
        update_data["note"] = order_update.note
    if update_data:
        update_data["updated_at"] = datetime.utcnow().isoformat()

    if not update_data:
        return _load_shop_order(order_id)

    try:
        try:
            updated = supabase.table("shop_orders").update(update_data).eq("id", order_id).execute()
        except Exception as ue:  # noqa: BLE001
            # refund columns missing (migration phase56 not run yet): keep the order moving without them
            if "refund" in str(ue).lower() or "status_before" in str(ue).lower():
                for k in ("refund_reason", "refund_requested_at", "refund_decline_reason", "refund_declined_at", "status_before_refund", "refund_evidence_urls", "refund_transfer_ref", "refunded_at"):
                    update_data.pop(k, None)
                updated = supabase.table("shop_orders").update(update_data).eq("id", order_id).execute()
            else:
                raise
        if not updated.data:
            raise HTTPException(status_code=500, detail="Failed to update shop order")
        if declining:
            try:
                if existing.get("customer_auth_id"):
                    await create_notification(existing["customer_auth_id"], "shop_order", "Refund request declined",
                                              f"The seller declined the refund for order #{order_id}: {order_update.decline_reason}. You can message the seller or contact support.",
                                              metadata={"order_id": order_id})
            except Exception:  # noqa: BLE001
                pass
        if order_update.status in ("canceled", "refunded") and order_update.status != existing.get("status"):
            from shop_stock import restore_stock
            restore_stock(supabase, order_id)  # puts back only what payment took
        if order_update.status is not None and order_update.status != existing.get("status"):
            await _notify_shop_order(order_id, "status", order_update.status)
        return _load_shop_order(order_id)
    except Exception as e:
        logging.error(f"Failed to update shop order: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to update shop order: {e}")


@api_router.post("/chat/messages", status_code=status.HTTP_201_CREATED)
async def create_chat_message(
    chat_message: ChatMessageCreate
):
    """Send a chat message for a booking via the generic chat endpoint."""
    try:
        if (chat_message.message_type or "text") == "text":
            enforce_no_contact_sharing(chat_message.message)
        if chat_message.conversation_id is not None:
            return send_shared_chat_message(
                conversation_id=chat_message.conversation_id,
                auth_id=chat_message.auth_id,
                message=chat_message.message,
                message_type=chat_message.message_type,
                location_data=chat_message.location_data,
                invoice_data=chat_message.invoice_data,
                recommendation_data=chat_message.recommendation_data,
            )
        if chat_message.booking_id is None:
            raise HTTPException(status_code=400, detail="booking_id or conversation_id is required")
        booking_response = supabase.table("bookings").select("id, customer_auth_id, provider_id, stylist_auth_id").eq("id", chat_message.booking_id).execute()
        if not booking_response.data:
            raise HTTPException(status_code=404, detail="Booking not found")
        booking = booking_response.data[0]
        if not is_chat_participant(booking, chat_message.auth_id):
            raise HTTPException(status_code=403, detail="You are not a participant in this booking")

        customer_auth_id = booking.get("customer_auth_id")
        provider_uuid = get_booking_provider_uuid(booking)
        receiver_auth_id = provider_uuid if chat_message.auth_id == customer_auth_id else customer_auth_id
        _assert_not_blocked(chat_message.auth_id, receiver_auth_id)

        if not check_table_exists("chats"):
            raise HTTPException(status_code=503, detail="Chat service not available")

        chat_data = {
            "booking_id": chat_message.booking_id,
            "sender_auth_id": chat_message.auth_id,
            "receiver_auth_id": receiver_auth_id,
            "message": chat_message.message.strip(),
            "read": False,
            "created_at": datetime.utcnow().isoformat(),
        }
        result = supabase.table("chats").insert(chat_data).execute()
        if not result.data:
            raise HTTPException(status_code=500, detail="Failed to send message")
        inserted = result.data[0]
        try:
            sender_name = "Someone"
            sender_response = supabase.table("users").select("name").eq("auth_id", chat_message.auth_id).limit(1).execute()
            if sender_response.data:
                sender_name = sender_response.data[0].get("name") or sender_name
            await create_notification(
                recipient_auth_id=receiver_auth_id,
                notification_type="chat_message",
                title="New Message",
                message=f"{sender_name} sent you a message about your booking",
                actor_auth_id=chat_message.auth_id,
                metadata={"booking_id": chat_message.booking_id, "chat_id": inserted.get("id")}
            )
        except Exception:
            pass
        return inserted
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Failed to create chat message: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to create chat message: {e}")


@api_router.post("/payments/paystack/shop/initialize")
def initialize_paystack_shop_payment(request: ShopPaystackInitRequest):
    """Initialize a Paystack transaction for a shop order."""
    headers = get_paystack_headers()
    if not headers:
        raise HTTPException(status_code=503, detail="Payment gateway not configured. PAYSTACK_SECRET_KEY is missing.")

    if request.amount <= 0:
        raise HTTPException(status_code=400, detail="Amount must be greater than 0")

    _require_shop_order_tables()
    order_response = supabase.table("shop_orders").select("*").eq("id", request.order_id).limit(1).execute()
    if not order_response.data:
        raise HTTPException(status_code=404, detail="Shop order not found")

    reference = f"istylist_shop_order_{uuid.uuid4().hex[:12]}"
    # Charge what the order really costs, never an amount supplied by the browser or app
    server_total = float(order_response.data[0].get("total_amount") or 0)
    if server_total > 0:
        request.amount = server_total
    amount_kobo = int(round(request.amount * 100))
    payload = {
        "email": request.email,
        "amount": amount_kobo,
        "reference": reference,
        "metadata": {
            "purpose": "shop_order",
            "order_id": request.order_id,
        }
    }
    if request.callback_url:
        payload["callback_url"] = request.callback_url

    response = requests.post(
        "https://api.paystack.co/transaction/initialize",
        json=payload,
        headers=headers,
        timeout=30,
    )
    if response.status_code != 200:
        logging.error(f"Paystack shop initialize failed: {response.text}")
        raise HTTPException(status_code=502, detail="Failed to initialize payment with Paystack")

    paystack_data = response.json()
    if not paystack_data.get("status"):
        raise HTTPException(status_code=400, detail=paystack_data.get("message", "Paystack initialization failed"))

    payment_record = {
        "reference": reference,
        "email": request.email,
        "amount": request.amount,
        "purpose": "shop_order",
        "booking_id": request.order_id,
        "status": "pending",
        "paystack_access_code": paystack_data["data"].get("access_code"),
        "created_at": datetime.utcnow().isoformat(),
    }
    try:
        if check_table_exists("payments"):
            supabase.table("payments").insert(payment_record).execute()
    except Exception as e:
        logging.warning(f"Could not insert shop payment row: {e}")

    return {
        "status": True,
        "message": "Authorization URL created",
        "authorization_url": paystack_data["data"].get("authorization_url"),
        "access_code": paystack_data["data"].get("access_code"),
        "reference": reference,
    }


@api_router.get("/payments/paystack/shop/verify")
async def verify_paystack_shop_payment(reference: str = Query(..., description="Payment reference")):
    """Verify a Paystack shop order payment."""
    headers = get_paystack_headers()
    if not headers:
        raise HTTPException(status_code=503, detail="Payment gateway not configured")

    try:
        existing = None
        if check_table_exists("payments"):
            existing_resp = supabase.table("payments").select("*").eq("reference", reference).limit(1).execute()
            if existing_resp.data:
                existing = existing_resp.data[0]
                if existing.get("status") == "success" and existing.get("processed"):
                    return {
                        "status": "success",
                        "message": "Payment already verified and processed",
                        "reference": reference,
                        "amount": existing.get("amount"),
                    }

        response = requests.get(
            f"https://api.paystack.co/transaction/verify/{reference}",
            headers=headers,
            timeout=30,
        )
        if response.status_code != 200:
            raise HTTPException(status_code=502, detail="Failed to verify payment with Paystack")
        paystack_data = response.json()
        if not paystack_data.get("status"):
            raise HTTPException(status_code=400, detail="Payment verification failed")

        transaction = paystack_data["data"]
        tx_status = transaction.get("status")
        amount_naira = transaction.get("amount", 0) / 100
        metadata = transaction.get("metadata", {}) or {}
        order_id = metadata.get("order_id") or (existing.get("booking_id") if existing else None)

        if check_table_exists("payments"):
            supabase.table("payments").update({
                "status": tx_status,
                "paystack_response": transaction,
                "verified_at": datetime.utcnow().isoformat(),
            }).eq("reference", reference).execute()

        existing_order_status = None
        if tx_status == "success" and order_id:
            try:
                if check_table_exists("shop_orders"):
                    prior = supabase.table("shop_orders").select("status, total_amount").eq("id", int(order_id)).limit(1).execute().data or []
                    existing_order_status = prior[0].get("status") if prior else None
                    expected = float(prior[0].get("total_amount") or 0) if prior else 0.0
                    if prior and amount_naira + 0.5 < expected:
                        logging.error(f"Shop payment {reference}: paid {amount_naira} < order total {expected}; not confirming")
                        return {"status": "amount_mismatch", "message": "Paid amount does not match the order total. Contact support.", "reference": reference, "amount": amount_naira}
                    from shop_stock import take_stock
                    take_stock(supabase, int(order_id))
                    supabase.table("shop_orders").update({
                        "status": "confirmed",
                        "payment_reference": reference,
                        "updated_at": datetime.utcnow().isoformat(),
                    }).eq("id", int(order_id)).execute()
                    if (existing_order_status or "") != "confirmed":
                        await _notify_shop_order(int(order_id), "paid")
            except Exception as inner_e:
                logging.warning(f"Failed to update shop order after payment verify: {inner_e}")

        if check_table_exists("payments"):
            supabase.table("payments").update({
                "processed": True,
                "processed_at": datetime.utcnow().isoformat(),
            }).eq("reference", reference).execute()

        return {
            "status": tx_status,
            "message": f"Payment {tx_status}",
            "reference": reference,
            "amount": amount_naira,
        }
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Failed to verify shop payment: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to verify payment: {e}")


@api_router.get("/status")
def get_system_status():
    """Get backend status information."""
    connected = check_table_exists("users") and check_table_exists("payments")
    return {
        "status": "ok",
        "service": app.title,
        "version": app.version,
        "timestamp": datetime.utcnow().isoformat(),
        "supabase_tables_available": connected,
    }


@api_router.post("/status")
def post_system_status(payload: StatusCreateRequest):
    """Accept a status update from a client."""
    logging.info(f"Status update received: status={payload.status} message={payload.message}")
    return {
        "status": "ok",
        "received": {
            "status": payload.status,
            "message": payload.message,
            "meta": payload.meta,
            "timestamp": datetime.utcnow().isoformat(),
        }
    }


@api_router.get("/admin/reported-no-shows")
def admin_reported_no_shows(
    x_admin_key: str = Header(None, alias="X-ADMIN-KEY"),
    limit: int = Query(20, ge=1, le=100),
):
    """No-show disputes / reports. Reuses bookings table with no-show statuses."""
    _require_admin_key(x_admin_key)
    if not check_table_exists("bookings"):
        return {"items": [], "total": 0}
    no_show_statuses = [
        STATUS_NO_SHOW_PENDING,
        STATUS_USER_NO_SHOW,
        STATUS_PROVIDER_NO_SHOW,
        STATUS_DISPUTED,
    ]
    try:
        # Filter to any no-show-related status, newest first
        res = supabase.table("bookings").select("*", count="exact").in_(
            "status", no_show_statuses
        ).order("created_at", desc=True).limit(limit).execute()
        items = res.data or []

        # Light enrichment - names
        auth_ids = set()
        for b in items:
            if b.get("provider_auth_id"):
                auth_ids.add(b["provider_auth_id"])
            if b.get("customer_auth_id"):
                auth_ids.add(b["customer_auth_id"])
        name_map = {}
        if auth_ids:
            try:
                u_res = supabase.table("users").select("auth_id, name").in_(
                    "auth_id", list(auth_ids)
                ).execute()
                for u in (u_res.data or []):
                    name_map[u["auth_id"]] = u.get("name")
            except Exception:
                pass
        out = _enrich_admin_booking_people(items)
        # Amount held in escrow = services total + travel fee (falls back to the booking's own total)
        try:
            ids = [b["id"] for b in out if b.get("id") is not None]
            sums = {}
            if ids and check_table_exists("booking_services"):
                for r in supabase.table("booking_services").select("booking_id, price").in_("booking_id", ids).execute().data or []:
                    sums[r["booking_id"]] = sums.get(r["booking_id"], 0) + float(r.get("price") or 0)
            for b in out:
                base = sums.get(b.get("id")) or float(b.get("total_amount") or b.get("service_price") or 0)
                b["amount_held"] = round(base + (float(b.get("travel_fee") or 0) if b.get("id") in sums else 0), 2)
        except Exception as exc:  # noqa: BLE001
            logging.warning(f"no-show amount enrich failed: {exc}")
        return {"items": out, "total": res.count if res.count is not None else len(out)}
    except Exception as e:
        logging.error(f"admin_reported_no_shows failed: {e}")
        raise HTTPException(status_code=500, detail=f"Failed: {e}")


@api_router.get("/admin/providers")
def admin_list_providers(
    x_admin_key: str = Header(None, alias="X-ADMIN-KEY"),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    search: Optional[str] = Query(None, description="Name, email, or phone fragment"),
):
    """Paginated list of providers with stylists join (best-effort)."""
    _require_admin_key(x_admin_key)
    if not check_table_exists("users"):
        return {"providers": [], "total": 0}
    try:
        q = supabase.table("users").select("*", count="exact").eq("role", "stylist")
        if search:
            term = search.strip().replace(",", "")
            q = q.or_(f"name.ilike.%{term}%,email.ilike.%{term}%,phone.ilike.%{term}%")
        q = q.order("id", desc=True).range(offset, offset + limit - 1)
        res = q.execute()
        users = res.data or []

        # Attach stylists data
        user_ids = [u["id"] for u in users]
        stylists_map = {}
        if user_ids and check_table_exists("stylists"):
            try:
                s_res = supabase.table("stylists").select("*").in_("user_id", user_ids).execute()
                for s in (s_res.data or []):
                    stylists_map[s["user_id"]] = s
            except Exception:
                pass

        kyc_map = {}
        if user_ids and check_table_exists("kyc_submissions"):
            try:
                kyc_res = supabase.table("kyc_submissions").select("user_auth_id,status,rejection_reason").in_(
                    "user_auth_id", [u.get("auth_id") for u in users if u.get("auth_id")]
                ).execute()
                kyc_map = {row["user_auth_id"]: row for row in (kyc_res.data or [])}
            except Exception:
                pass

        out = []
        for u in users:
            s = stylists_map.get(u["id"], {})
            out.append({
                "id": u.get("id"),
                "auth_id": u.get("auth_id"),
                "name": u.get("name"),
                "email": u.get("email"),
                "phone": u.get("phone"),
                "city": u.get("city"),
                "country": u.get("country"),
                "created_at": u.get("created_at"),
                "is_verified": s.get("is_verified"),
                "is_premium": s.get("is_premium"),
                "provider_type": s.get("provider_type"),
                "business_name": s.get("business_name"),
                "hourly_rate": s.get("hourly_rate"),
                "rating": s.get("rating"),
                "moderation_status": u.get("moderation_status") or "active",
                "moderation_reason": u.get("moderation_reason"),
                "kyc_status": (kyc_map.get(u.get("auth_id")) or {}).get("status") or "not_submitted",
                "kyc_rejection_reason": (kyc_map.get(u.get("auth_id")) or {}).get("rejection_reason"),
            })
        return {
            "providers": out,
            "total": res.count or len(out),
            "limit": limit,
            "offset": offset,
        }
    except Exception as e:
        logging.error(f"admin_list_providers failed: {e}")
        raise HTTPException(status_code=500, detail=f"Failed: {e}")


@api_router.get("/admin/users")
def admin_list_users(
    x_admin_key: str = Header(None, alias="X-ADMIN-KEY"),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    search: Optional[str] = Query(None),
):
    _require_admin_key(x_admin_key)
    try:
        q = supabase.table("users").select("*", count="exact").order("id", desc=True)
        if search:
            term = search.strip().replace(",", "")
            q = q.or_(f"name.ilike.%{term}%,email.ilike.%{term}%,phone.ilike.%{term}%")
        res = q.range(offset, offset + limit - 1).execute()
        users = [{
            **u,
            "moderation_status": u.get("moderation_status") or ("deactivated" if u.get("is_deleted") else "active"),
        } for u in (res.data or [])]
        return {"users": users, "total": res.count or len(users), "limit": limit, "offset": offset}
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Failed to list users: {exc}")


@api_router.get("/admin/users/{auth_id}")
def admin_user_detail(auth_id: str, x_admin_key: str = Header(None, alias="X-ADMIN-KEY")):
    _require_admin_key(x_admin_key)
    user_res = supabase.table("users").select("*").eq("auth_id", auth_id).limit(1).execute()
    if not user_res.data:
        user_res = supabase.table("users").select("*").eq("id", auth_id).limit(1).execute()
    if not user_res.data:
        raise HTTPException(status_code=404, detail="User not found")
    user = user_res.data[0]
    canonical_auth_id = user.get("auth_id")
    customer_bookings = supabase.table("bookings").select("*").eq("customer_auth_id", canonical_auth_id).order("created_at", desc=True).limit(100).execute()
    provider_refs = [canonical_auth_id, user.get("id")]
    stylist = None
    if user.get("role") == "stylist" and check_table_exists("stylists"):
        stylist_res = supabase.table("stylists").select("*").eq("user_id", user.get("id")).limit(1).execute()
        stylist = (stylist_res.data or [None])[0]
        if stylist:
            provider_refs.extend([stylist.get("id"), stylist.get("auth_id"), stylist.get("user_id")])
    provider_refs = [str(ref) for ref in provider_refs if ref is not None]
    provider_bookings = supabase.table("bookings").select("*").in_("provider_id", provider_refs).order("created_at", desc=True).limit(100).execute()
    bookings_by_id = {b.get("id"): b for b in (customer_bookings.data or []) + (provider_bookings.data or [])}
    payments = []
    if check_table_exists("payments"):
        booking_ids = list(bookings_by_id)
        if booking_ids:
            payments = supabase.table("payments").select("*").in_("booking_id", booking_ids).order("created_at", desc=True).limit(100).execute().data or []
    services = []
    earnings = []
    kyc_status = None
    if user.get("role") == "stylist":
        if check_table_exists("kyc_submissions"):
            kyc = supabase.table("kyc_submissions").select("status,rejection_reason").eq("user_auth_id", auth_id).limit(1).execute()
            if kyc.data:
                kyc_status = kyc.data[0]
        if stylist and check_table_exists("services"):
            services = supabase.table("services").select("*").eq("stylist_id", stylist.get("id")).execute().data or []
        if check_table_exists("wallet_transactions"):
            earnings = supabase.table("wallet_transactions").select("*").eq("user_auth_id", auth_id).order("created_at", desc=True).limit(100).execute().data or []
    availability = []
    if stylist and check_table_exists("provider_availability"):
        availability = supabase.table("provider_availability").select("*").in_("provider_id", provider_refs).execute().data or []
    return {"user": user, "provider": stylist, "kyc": kyc_status, "availability": availability, "bookings": list(bookings_by_id.values()), "payments": payments, "services": services, "earnings": earnings}


@api_router.post("/admin/{account_type}/{auth_id}/moderation")
def admin_moderate_account(
    account_type: str,
    auth_id: str,
    body: AdminModerationAction,
    x_admin_key: str = Header(None, alias="X-ADMIN-KEY"),
):
    _require_admin_key(x_admin_key)
    if account_type not in {"user", "provider"}:
        raise HTTPException(status_code=400, detail="Invalid account type")
    action = body.action.lower()
    action_map = {"suspend": "suspended", "unsuspend": "active", "deactivate": "deactivated"}
    if action not in action_map and action not in {"approve", "reject"}:
        raise HTTPException(status_code=400, detail="Invalid moderation action")
    if action in {"suspend", "deactivate", "reject"} and not (body.reason or "").strip():
        raise HTTPException(status_code=400, detail="A reason is required")
    existing = supabase.table("users").select("id, auth_id, role").eq("auth_id", auth_id).limit(1).execute()
    if not existing.data:
        existing = supabase.table("users").select("id, auth_id, role").eq("id", auth_id).limit(1).execute()
    if not existing.data or (account_type == "provider" and existing.data[0].get("role") != "stylist"):
        raise HTTPException(status_code=404, detail="Account not found")
    if action in {"approve", "reject"} and account_type != "provider":
        raise HTTPException(status_code=400, detail="Verification actions are for providers only")
    if action in {"approve", "reject"}:
        if not check_table_exists("kyc_submissions"):
            raise HTTPException(status_code=503, detail="KYC tables not provisioned")
        canonical_auth_id = existing.data[0].get("auth_id")
        kyc_update = {"status": "verified" if action == "approve" else "rejected", "reviewed_at": datetime.now(timezone.utc).isoformat()}
        if action == "reject":
            kyc_update["rejection_reason"] = body.reason
        kyc_res = supabase.table("kyc_submissions").update(kyc_update).eq("user_auth_id", canonical_auth_id).execute()
        if not kyc_res.data:
            raise HTTPException(status_code=404, detail="KYC submission not found")
        # Keep the public provider flag (used by cards, search and feed) in step with KYC.
        try:
            supabase.table("stylists").update({"is_verified": action == "approve"}).eq("auth_id", canonical_auth_id).execute()
        except Exception as e:
            logging.warning(f"[kyc] could not sync stylists.is_verified for {canonical_auth_id}: {e}")
        try:
            from push_and_public import notify_user_sync
            if action == "approve":
                notify_user_sync(canonical_auth_id, "kyc_approved", "You're verified",
                                 "Your identity verification was approved. Your profile now shows the verified tick.")
            else:
                notify_user_sync(canonical_auth_id, "kyc_rejected", "Verification not approved",
                                 "Your identity verification was not approved: " + (body.reason or "please resubmit your documents."))
        except Exception as _ne:
            logging.warning(f"[kyc] notification failed: {_ne}")
        _admin_log(account_type, canonical_auth_id, "provider_approved" if action == "approve" else "provider_verification_rejected", body.reason)
        return kyc_res.data[0]
    canonical_auth_id = existing.data[0].get("auth_id")
    updated = supabase.table("users").update({
        "moderation_status": action_map[action],
        "moderation_reason": body.reason,
        "moderation_at": datetime.now(timezone.utc).isoformat(),
        "moderation_by": "admin_dashboard",
    }).eq("auth_id", canonical_auth_id).execute()
    _admin_log(account_type, canonical_auth_id, f"{account_type}_{action}", body.reason)
    return updated.data[0] if updated.data else {"auth_id": canonical_auth_id, "moderation_status": action_map[action]}


# ====================================================================
# END PHASE 4 - ADMIN DASHBOARD FOUNDATION
# ====================================================================




# ==================== PHASE 8 LEAN - TRUST, SAFETY, REPORTS, SUPPORT =====

class ReportCreate(BaseModel):
    reporter_auth_id: str
    target_type: str       # 'provider' | 'customer' | 'post' | 'review' | 'chat'
    target_id: str
    reason: str            # one of REPORT_REASONS
    description: Optional[str] = None


class SupportTicketCreate(BaseModel):
    user_auth_id: Optional[str] = None  # may be null for guest submissions
    name: str
    email: EmailStr
    category: str
    subject: str
    message: str
    attachment_urls: Optional[List[str]] = None  # screenshots uploaded to the `media` bucket


def _clean_attachment_urls(urls):
    """Keep up to 4 https URLs that point at our own Supabase storage; drop anything else."""
    base = (os.environ.get("SUPABASE_URL") or "").rstrip("/")
    out = []
    for u in (urls or [])[:4]:
        u = str(u).strip()
        if base and u.startswith(base + "/storage/v1/object/public/media/") and len(u) < 600:
            out.append(u)
    return out


REPORT_REASONS = {
    "spam", "scam_fraud", "harassment", "impersonation", "hate_speech",
    "inappropriate_content", "copyright_violation", "fake_profile", "other",
}
REPORT_TARGET_TYPES = {"provider", "customer", "post", "review", "chat", "event", "product", "shop"}
REPORT_STATUSES = {"pending", "under_review", "resolved", "dismissed"}
SUPPORT_CATEGORIES = {
    "account", "booking", "payment", "provider", "technical_issue",
    "abuse_report", "other",
}


# ----- Legal pages (public) ----------------------------------------------

@api_router.get("/legal/{slug}")
def get_legal_page(slug: str):
    """Public: fetch a legal page by slug. Guests can read."""
    try:
        res = supabase.table("legal_pages").select("*").eq("slug", slug).limit(1).execute()
    except Exception as e:
        msg = str(e).lower()
        if "legal_pages" in msg or "does not exist" in msg or "could not find the table" in msg:
            raise HTTPException(
                status_code=503,
                detail="Legal pages not provisioned. Apply phase8_lean_trust_safety.sql migration.",
            )
        logging.error(f"[legal] fetch failed: {e}")
        raise HTTPException(status_code=500, detail=str(e))
    if not res.data:
        raise HTTPException(status_code=404, detail=f"Legal page '{slug}' not found")
    return res.data[0]


@api_router.get("/legal")
def list_legal_pages():
    """Public: list available legal page slugs + titles."""
    try:
        res = supabase.table("legal_pages").select("slug,title,updated_at").order("slug").execute()
        return {"pages": res.data or []}
    except Exception as e:
        msg = str(e).lower()
        if "legal_pages" in msg:
            return {"pages": []}
        raise HTTPException(status_code=500, detail=str(e))


# ----- Reports -----------------------------------------------------------

@api_router.post("/reports", status_code=status.HTTP_201_CREATED)
def create_report(body: ReportCreate):
    """Authenticated users submit a report on a provider/customer/post/review/chat."""
    if body.target_type not in REPORT_TARGET_TYPES:
        raise HTTPException(status_code=400, detail=f"target_type must be one of {sorted(REPORT_TARGET_TYPES)}")
    if body.reason not in REPORT_REASONS:
        raise HTTPException(status_code=400, detail=f"reason must be one of {sorted(REPORT_REASONS)}")
    if not body.target_id or not str(body.target_id).strip():
        raise HTTPException(status_code=400, detail="target_id is required")
    if not body.reporter_auth_id or not body.reporter_auth_id.strip():
        raise HTTPException(status_code=400, detail="reporter_auth_id is required (login required)")

    payload = {
        "reporter_auth_id": body.reporter_auth_id,
        "target_type": body.target_type,
        "target_id": str(body.target_id),
        "reason": body.reason,
        "description": (body.description or "").strip() or None,
        "status": "pending",
    }
    try:
        res = supabase.table("reports").insert(payload).execute()
    except Exception as e:
        msg = str(e).lower()
        if "reports" in msg and ("does not exist" in msg or "could not find the table" in msg):
            raise HTTPException(
                status_code=503,
                detail="Reports table not provisioned. Apply phase8_lean_trust_safety.sql migration.",
            )
        logging.error(f"[reports] insert failed: {e}")
        raise HTTPException(status_code=500, detail=str(e))
    try:
        from admin_alerts_routes import add_admin_alert
        add_admin_alert(supabase, "report", "New report", f"A {payload.get('target_type') or 'user'} was reported" + (f": {str(payload.get('reason'))[:120]}" if payload.get("reason") else "."), "/admin/reports")
    except Exception:
        pass
    return {"ok": True, "report_id": res.data[0]["id"] if res.data else None}


@api_router.get("/admin/reports")
def admin_list_reports(
    status_filter: Optional[str] = None,
    target_type: Optional[str] = None,
    limit: int = 100,
    offset: int = 0,
    x_admin_key: Optional[str] = Header(None, alias="X-ADMIN-KEY"),
):
    """Admin: list reports with status/target filters."""
    admin_dash_key = os.environ.get("ADMIN_DASH_KEY", "")
    if not x_admin_key or x_admin_key != admin_dash_key:
        raise HTTPException(status_code=401, detail="Invalid or missing admin key")
    try:
        q = supabase.table("reports").select("*", count="exact")
        if status_filter:
            if status_filter not in REPORT_STATUSES:
                raise HTTPException(status_code=400, detail=f"status_filter must be one of {sorted(REPORT_STATUSES)}")
            q = q.eq("status", status_filter)
        if target_type:
            if target_type not in REPORT_TARGET_TYPES:
                raise HTTPException(status_code=400, detail=f"target_type must be one of {sorted(REPORT_TARGET_TYPES)}")
            q = q.eq("target_type", target_type)
        q = q.order("created_at", desc=True).range(offset, offset + limit - 1)
        res = q.execute()
        return {"reports": res.data or [], "total": res.count or 0, "limit": limit, "offset": offset}
    except HTTPException:
        raise
    except Exception as e:
        msg = str(e).lower()
        if "reports" in msg and ("does not exist" in msg or "could not find the table" in msg):
            raise HTTPException(
                status_code=503,
                detail="Reports table not provisioned. Apply phase8_lean_trust_safety.sql migration.",
            )
        logging.error(f"[admin/reports] failed: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@api_router.put("/admin/reports/{report_id}")
def admin_update_report(
    report_id: int,
    body: ReportAdminUpdate,
    x_admin_key: Optional[str] = Header(None, alias="X-ADMIN-KEY"),
):
    """Admin: update report status / notes."""
    admin_dash_key = os.environ.get("ADMIN_DASH_KEY", "")
    if not x_admin_key or x_admin_key != admin_dash_key:
        raise HTTPException(status_code=401, detail="Invalid or missing admin key")
    update: dict = {}
    if body.status is not None:
        if body.status not in REPORT_STATUSES:
            raise HTTPException(status_code=400, detail=f"status must be one of {sorted(REPORT_STATUSES)}")
        update["status"] = body.status
        if body.status in ("resolved", "dismissed"):
            update["resolved_at"] = datetime.now(timezone.utc).isoformat()
            if body.resolved_by_auth_id:
                update["resolved_by"] = body.resolved_by_auth_id
    if body.admin_notes is not None:
        update["admin_notes"] = body.admin_notes.strip() or None
    if not update:
        raise HTTPException(status_code=400, detail="Nothing to update")
    try:
        res = supabase.table("reports").update(update).eq("id", report_id).execute()
    except Exception as e:
        logging.error(f"[admin/reports] update failed: {e}")
        raise HTTPException(status_code=500, detail=str(e))
    if not res.data:
        raise HTTPException(status_code=404, detail="Report not found")
    return {"ok": True, "report": res.data[0]}


# ----- Support tickets ---------------------------------------------------

@api_router.post("/support/tickets", status_code=status.HTTP_201_CREATED)
def create_support_ticket(body: SupportTicketCreate):
    """Submit a support ticket. user_auth_id is optional (guests allowed)."""
    if body.category not in SUPPORT_CATEGORIES:
        raise HTTPException(status_code=400, detail=f"category must be one of {sorted(SUPPORT_CATEGORIES)}")
    for field, val in (("name", body.name), ("subject", body.subject), ("message", body.message)):
        if not val or not str(val).strip():
            raise HTTPException(status_code=400, detail=f"{field} is required")
    payload = {
        "user_auth_id": body.user_auth_id,
        "name": body.name.strip(),
        "email": str(body.email),
        "category": body.category,
        "subject": body.subject.strip(),
        "message": body.message.strip(),
        "status": "open",
    }
    shots = _clean_attachment_urls(body.attachment_urls)
    if shots:
        payload["attachment_urls"] = shots
    try:
        try:
            res = supabase.table("support_tickets").insert(payload).execute()
        except Exception as col_err:
            # phase85 not run yet: save the ticket without the screenshots rather than losing the message
            if shots and "attachment_urls" in str(col_err):
                payload.pop("attachment_urls", None)
                payload["message"] += "\n\nScreenshots: " + ", ".join(shots)
                res = supabase.table("support_tickets").insert(payload).execute()
            else:
                raise
    except Exception as e:
        msg = str(e).lower()
        if "support_tickets" in msg and ("does not exist" in msg or "could not find the table" in msg):
            raise HTTPException(
                status_code=503,
                detail="Support tickets table not provisioned. Apply phase8_lean_trust_safety.sql migration.",
            )
        logging.error(f"[support] insert failed: {e}")
        raise HTTPException(status_code=500, detail=str(e))
    try:
        from admin_alerts_routes import add_admin_alert
        add_admin_alert(supabase, "support", "New support ticket", str(payload.get("subject") or payload.get("message") or "A user needs help")[:160], "/admin/support")
    except Exception:
        pass
    return {"ok": True, "ticket_id": res.data[0]["id"] if res.data else None}


# ============================================================================
# PHASE 9 - PRE-LAUNCH COMPLETION
# ============================================================================

# ==================== MODELS - Phase 9 ====================

class NoShowDisputeResolution(BaseModel):
    """Admin resolution for disputed no-show"""
    booking_id: int
    resolution: str  # "favor_customer", "favor_provider", "split", "dismiss"
    admin_notes: Optional[str] = None

class PlatformEarningsResponse(BaseModel):
    """Platform revenue metrics"""
    total_revenue: float
    revenue_today: float
    revenue_this_month: float
    booking_fees_earned: float
    withdrawal_fees_earned: float
    pending_payouts: float
    completed_payouts: float
    shop_order_revenue: float = 0
    shop_platform_earnings: float = 0

class SupportTicketUpdate(BaseModel):
    """Admin update for support ticket"""
    status: Optional[str] = None  # open, pending, resolved, closed
    admin_notes: Optional[str] = None
    admin_reply: Optional[str] = None

class CopyrightComplaintCreate(BaseModel):
    """Copyright complaint submission"""
    complainant_name: str
    complainant_email: EmailStr
    complaint_type: str  # content, profile_photo, post, service_image
    target_type: str     # post, user, service, review
    target_id: str
    target_url: Optional[str] = None
    original_work_description: str
    proof_of_ownership: Optional[str] = None
    infringing_content_description: str
    good_faith_statement: str
    accuracy_statement: str
    electronic_signature: str

class CopyrightComplaintUpdate(BaseModel):
    """Admin update for copyright complaint"""
    status: Optional[str] = None  # pending, under_review, action_taken, dismissed, escalated
    admin_notes: Optional[str] = None
    action_taken: Optional[str] = None

class LegalPageUpdate(BaseModel):
    """Admin update for legal page content"""
    content: str


# ==================== TASK 1: NO-SHOW DISPUTE RESOLUTION ====================

@api_router.post("/admin/no-show/resolve")
async def admin_resolve_no_show_dispute(
    body: NoShowDisputeResolution,
    x_admin_key: str = Header(None, alias="X-ADMIN-KEY"),
):
    """
    Admin manually resolves a disputed no-show.
    Protected by X-ADMIN-KEY.
    """
    admin_key = os.environ.get("ADMIN_DASH_KEY")
    if not admin_key or not x_admin_key or x_admin_key != admin_key:
        raise HTTPException(status_code=401, detail="Invalid or missing admin key")

    # Fetch booking
    try:
        booking_resp = supabase.table("bookings").select("*").eq("id", body.booking_id).single().execute()
        booking = booking_resp.data
        if not booking:
            raise HTTPException(status_code=404, detail="Booking not found")
    except Exception as e:
        logging.error(f"[admin] dispute resolve fetch failed: {e}")
        raise HTTPException(status_code=500, detail="Failed to fetch booking")

    # Must be disputed or no_show_pending
    if booking.get("status") not in [STATUS_DISPUTED, STATUS_NO_SHOW_PENDING]:
        raise HTTPException(
            status_code=400,
            detail=f"Cannot resolve booking with status '{booking.get('status')}'"
        )

    # Determine new status and escrow action.
    # favor_customer = the provider was the no-show -> customer is refunded.
    # favor_provider = the customer was the no-show -> provider is paid.
    resolution = body.resolution
    if resolution == "favor_customer":
        new_status, escrow_action = STATUS_PROVIDER_NO_SHOW, "refund"
    elif resolution == "favor_provider":
        new_status, escrow_action = STATUS_USER_NO_SHOW, "release"
    elif resolution == "dismiss":
        new_status, escrow_action = "confirmed", None  # dispute dropped, booking goes ahead
    elif resolution == "split":
        raise HTTPException(status_code=400, detail="Split resolution is not supported yet")
    else:
        raise HTTPException(status_code=400, detail="Invalid resolution type")

    customer_auth_id = booking.get("customer_auth_id")
    provider_auth_id = booking.get("provider_auth_id")

    try:
        update_data = {
            "status": new_status,
            "dispute_opened": False,
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }
        if body.admin_notes:
            update_data["admin_notes"] = body.admin_notes[:1000]
        # Optional columns may not exist on every database: drop whichever one the error names and retry.
        optional = ["updated_at", "admin_notes", "dispute_opened"]
        last_err = None
        for _ in range(len(optional) + 1):
            try:
                supabase.table("bookings").update(update_data).eq("id", body.booking_id).execute()
                last_err = None
                break
            except Exception as inner:  # noqa: BLE001
                last_err = inner
                msg = str(inner)
                drop = next((c for c in optional if c in update_data and c in msg), None)
                if not drop:
                    break
                update_data.pop(drop, None)
        if last_err:
            raise last_err
    except Exception as e:
        logging.error(f"[admin] dispute resolution update failed: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to update booking: {str(e)[:300]}")

    # Move the escrowed money (both helpers are idempotent).
    try:
        if escrow_action == "refund" and customer_auth_id:
            await _refund_escrow_to_customer(body.booking_id, customer_auth_id)
        elif escrow_action == "release" and provider_auth_id and customer_auth_id:
            await _release_escrow_to_provider(body.booking_id, provider_auth_id, customer_auth_id)
    except Exception as e:
        logging.error(f"[admin] escrow action failed for booking {body.booking_id}: {e}")

    # Tell both sides (in-app + push).
    messages = {
        "favor_customer": ("Dispute resolved in your favour. Your payment has been refunded.", "Dispute resolved. The provider was found to be a no-show and the customer was refunded."),
        "favor_provider": ("Dispute resolved. The no-show was confirmed and the booking is closed.", "Dispute resolved in your favour. Your payment has been released."),
        "dismiss": ("The dispute was dismissed and your booking stays confirmed.", "The dispute was dismissed and the booking stays confirmed."),
    }[resolution]
    try:
        from push_and_public import notify_user_sync
        meta = {"booking_id": body.booking_id, "resolution": resolution}
        if customer_auth_id:
            notify_user_sync(customer_auth_id, "dispute_resolved", "Dispute resolved", messages[0], meta)
        if provider_auth_id:
            notify_user_sync(provider_auth_id, "dispute_resolved", "Dispute resolved", messages[1], meta)
    except Exception as e:
        logging.warning(f"[admin] notification failed: {e}")

    return {
        "success": True,
        "booking_id": body.booking_id,
        "new_status": new_status,
        "resolution": resolution
    }


# ==================== TASK 2: PLATFORM EARNINGS DASHBOARD ====================

@api_router.get("/admin/platform-earnings")
def admin_platform_earnings(
    x_admin_key: str = Header(None, alias="X-ADMIN-KEY"),
):
    """
    Admin dashboard for platform revenue metrics.
    Protected by X-ADMIN-KEY.
    """
    admin_key = os.environ.get("ADMIN_DASH_KEY")
    if not admin_key or not x_admin_key or x_admin_key != admin_key:
        raise HTTPException(status_code=401, detail="Invalid or missing admin key")

    now = datetime.now(timezone.utc)
    today_start = now.replace(hour=0, minute=0, second=0, microsecond=0)
    month_start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)

    try:
        # Fetch all withdrawal requests for fee calculation
        withdrawals_resp = supabase.table("withdrawal_requests").select(
            "gross_amount, fee_amount, net_amount, status, created_at"
        ).execute()
        withdrawals = withdrawals_resp.data or []

        # Calculate withdrawal fees
        total_withdrawal_fees = sum(
            float(w.get("fee_amount") or 0)
            for w in withdrawals
            if w.get("status") in ["approved", "pending"]
        )
        
        pending_payouts = sum(
            float(w.get("gross_amount") or 0)
            for w in withdrawals
            if w.get("status") == "pending"
        )
        
        completed_payouts = sum(
            float(w.get("gross_amount") or 0)
            for w in withdrawals
            if w.get("status") == "approved"
        )

        # Fetch all bookings for platform fees (graceful fallback if migration not applied)
        booking_fees_earned = 0
        try:
            bookings_resp = supabase.table("bookings").select(
                "platform_fee_amount, created_at"
            ).execute()
            bookings = bookings_resp.data or []
            
            booking_fees_earned = sum(
                float(b.get("platform_fee_amount") or 0)
                for b in bookings
            )
        except Exception as booking_err:
            # Graceful fallback if platform_fee_amount column doesn't exist yet
            logging.warning(f"[admin] platform fees column missing (apply phase9 migration): {booking_err}")
            booking_fees_earned = 0

        shop_order_revenue = 0
        shop_platform_earnings = 0
        if check_table_exists("shop_orders"):
            shop_orders = supabase.table("shop_orders").select("*").execute().data or []
            for order in shop_orders:
                shop_order_revenue += float(order.get("total_amount") or order.get("amount") or 0)
                shop_platform_earnings += float(order.get("platform_fee_amount") or order.get("commission_amount") or order.get("shop_commission_amount") or 0)

        # Calculate totals from recorded platform-fee fields
        total_revenue = booking_fees_earned + total_withdrawal_fees + shop_platform_earnings

        # Today's revenue
        revenue_today = sum(
            float(w.get("fee_amount") or 0)
            for w in withdrawals
            if w.get("created_at") and w.get("created_at") >= today_start.isoformat()
        )

        # This month's revenue
        revenue_this_month = sum(
            float(w.get("fee_amount") or 0)
            for w in withdrawals
            if w.get("created_at") and w.get("created_at") >= month_start.isoformat()
        )

        return {
            "total_revenue": round(total_revenue, 2),
            "revenue_today": round(revenue_today, 2),
            "revenue_this_month": round(revenue_this_month, 2),
            "booking_fees_earned": round(booking_fees_earned, 2),
            "withdrawal_fees_earned": round(total_withdrawal_fees, 2),
            "pending_payouts": round(pending_payouts, 2),
            "completed_payouts": round(completed_payouts, 2),
            "shop_order_revenue": round(shop_order_revenue, 2),
            "shop_platform_earnings": round(shop_platform_earnings, 2),
        }

    except Exception as e:
        logging.error(f"[admin] platform earnings failed: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to fetch platform earnings: {str(e)}")


# ==================== TASK 3: ADMIN SUPPORT DASHBOARD ====================

@api_router.get("/admin/support/tickets")
def admin_list_support_tickets(
    x_admin_key: str = Header(None, alias="X-ADMIN-KEY"),
    status: Optional[str] = Query(None, description="Filter by status: open, pending, resolved, closed"),
):
    """
    Admin dashboard for support tickets.
    Protected by X-ADMIN-KEY.
    """
    admin_key = os.environ.get("ADMIN_DASH_KEY")
    if not admin_key or not x_admin_key or x_admin_key != admin_key:
        raise HTTPException(status_code=401, detail="Invalid or missing admin key")

    try:
        query = supabase.table("support_tickets").select("*").order("created_at", desc=True).limit(200)
        
        if status:
            query = query.eq("status", status)
        
        resp = query.execute()
        tickets = resp.data or []

        return {
            "count": len(tickets),
            "tickets": tickets
        }

    except Exception as e:
        logging.error(f"[admin] support tickets list failed: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to fetch support tickets: {str(e)}")


@api_router.put("/admin/support/tickets/{ticket_id}")
async def admin_update_support_ticket(
    ticket_id: int,
    body: SupportTicketUpdate,
    x_admin_key: str = Header(None, alias="X-ADMIN-KEY"),
    auth_id: Optional[str] = Query(None, description="Admin auth_id (optional: admins sign in with the admin key, not an account)"),
):
    """
    Admin updates support ticket (status, reply, notes).
    Protected by X-ADMIN-KEY.
    """
    admin_key = os.environ.get("ADMIN_DASH_KEY")
    if not admin_key or not x_admin_key or x_admin_key != admin_key:
        raise HTTPException(status_code=401, detail="Invalid or missing admin key")

    # Fetch ticket (a real lookup failure is reported as such, not as "not found")
    try:
        rows = supabase.table("support_tickets").select("*").eq("id", ticket_id).limit(1).execute().data or []
    except Exception as e:
        logging.error(f"[admin] support ticket fetch failed: {e}")
        raise HTTPException(status_code=500, detail=f"Could not load the ticket: {e}")
    if not rows:
        raise HTTPException(status_code=404, detail="Support ticket not found")
    ticket = rows[0]

    # Build update
    update_data = {"updated_at": datetime.now(timezone.utc).isoformat()}
    
    if body.status:
        update_data["status"] = body.status
        if body.status == "resolved":
            if auth_id:
                update_data["resolved_by"] = auth_id
            update_data["resolved_at"] = datetime.now(timezone.utc).isoformat()
    
    if body.admin_notes:
        update_data["admin_notes"] = body.admin_notes
    
    if body.admin_reply:
        update_data["admin_reply"] = body.admin_reply
        if auth_id:
            update_data["replied_by"] = auth_id
        update_data["replied_at"] = datetime.now(timezone.utc).isoformat()

    # Update ticket
    # Older databases may not have every column (updated_at, admin_reply, replied_by...). Drop the ones
    # the database says it does not have and save the rest, so the status and reply are never lost.
    import re as _re
    dropped = []
    for _ in range(8):
        try:
            supabase.table("support_tickets").update(update_data).eq("id", ticket_id).execute()
            break
        except Exception as e:
            m = _re.search(r"'([a-z_]+)' column", str(e)) or _re.search(r'column "?([a-z_]+)"? (?:of relation|does not exist)', str(e))
            if m and m.group(1) in update_data and m.group(1) not in ("status",):
                dropped.append(m.group(1))
                update_data.pop(m.group(1), None)
                continue
            if "support_tickets_status_check" in str(e) and update_data.get("status") in ("pending", "closed"):
                # Database not yet widened (phase79): store the nearest allowed status instead of failing
                update_data["status"] = "in_progress" if update_data["status"] == "pending" else "resolved"
                continue
            logging.error(f"[admin] support ticket update failed: {e}")
            raise HTTPException(status_code=500, detail=f"Failed to update support ticket: {str(e)[:200]}")
    if dropped:
        logging.warning(f"[admin] support ticket saved without missing columns: {dropped} (run migrations phase8/phase9)")

    # Send notification if user provided auth_id
    if ticket.get("user_auth_id") and body.admin_reply:
        try:
            await create_notification(
                recipient_auth_id=ticket.get("user_auth_id"),
                notification_type="support_reply",
                title="Support Team Replied",
                message=f"Your support ticket #{ticket_id} has a new reply from our team.",
                metadata={"ticket_id": ticket_id}
            )
        except Exception as e:
            logging.warning(f"[admin] support notification failed: {e}")

    # Queue email notification
    _queue_email_notification(
        email_type="support_reply",
        recipient_email=ticket.get("email"),
        recipient_auth_id=ticket.get("user_auth_id"),
        subject=f"Support Ticket #{ticket_id} - Response from iStylist",
        body=body.admin_reply or "Your support ticket has been updated.",
        metadata={"ticket_id": ticket_id}
    )

    return {"success": True, "ticket_id": ticket_id}


# ==================== TASK 4: COPYRIGHT COMPLAINT SYSTEM ====================

@api_router.post("/copyright/report")
def submit_copyright_complaint(
    body: CopyrightComplaintCreate,
    auth_id: Optional[str] = Query(None, description="Optional auth_id if logged in"),
):
    """
    Submit a copyright complaint (DMCA-style).
    Public endpoint but supports optional auth.
    """
    # Validate complaint type
    valid_types = ["content", "profile_photo", "post", "service_image"]
    if body.complaint_type not in valid_types:
        raise HTTPException(status_code=400, detail=f"Invalid complaint_type. Must be one of: {valid_types}")

    # Validate target type
    valid_targets = ["post", "user", "service", "review"]
    if body.target_type not in valid_targets:
        raise HTTPException(status_code=400, detail=f"Invalid target_type. Must be one of: {valid_targets}")

    # Insert complaint
    try:
        insert_data = {
            "complainant_name": body.complainant_name[:255],
            "complainant_email": body.complainant_email[:255],
            "complainant_auth_id": auth_id,
            "complaint_type": body.complaint_type,
            "target_type": body.target_type,
            "target_id": body.target_id[:50],
            "target_url": body.target_url,
            "original_work_description": body.original_work_description,
            "proof_of_ownership": body.proof_of_ownership,
            "infringing_content_description": body.infringing_content_description,
            "good_faith_statement": body.good_faith_statement,
            "accuracy_statement": body.accuracy_statement,
            "electronic_signature": body.electronic_signature[:255],
            "status": "pending",
            "created_at": datetime.now(timezone.utc).isoformat(),
        }

        resp = supabase.table("copyright_complaints").insert(insert_data).execute()
        complaint = resp.data[0] if resp.data else None

        if not complaint:
            raise HTTPException(status_code=500, detail="Failed to create copyright complaint")

        # Queue email to admin
        _queue_email_notification(
            email_type="copyright_complaint",
            recipient_email=os.environ.get("ADMIN_EMAIL", "admin@istylist.com"),
            recipient_auth_id=None,
            subject=f"New Copyright Complaint #{complaint['id']}",
            body=f"A new copyright complaint has been submitted by {body.complainant_name}.",
            metadata={"complaint_id": complaint['id']}
        )

        return {
            "success": True,
            "complaint_id": complaint['id'],
            "message": "Copyright complaint submitted successfully. We will review it within 24-48 hours."
        }

    except Exception as e:
        logging.error(f"[copyright] complaint submission failed: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to submit copyright complaint: {str(e)}")


@api_router.get("/admin/copyright/complaints")
def admin_list_copyright_complaints(
    x_admin_key: str = Header(None, alias="X-ADMIN-KEY"),
    status: Optional[str] = Query(None, description="Filter by status"),
):
    """
    Admin dashboard for copyright complaints.
    Protected by X-ADMIN-KEY.
    """
    admin_key = os.environ.get("ADMIN_DASH_KEY")
    if not admin_key or not x_admin_key or x_admin_key != admin_key:
        raise HTTPException(status_code=401, detail="Invalid or missing admin key")

    try:
        query = supabase.table("copyright_complaints").select("*").order("created_at", desc=True).limit(200)
        
        if status:
            query = query.eq("status", status)
        
        resp = query.execute()
        complaints = resp.data or []

        return {
            "count": len(complaints),
            "complaints": complaints
        }

    except Exception as e:
        logging.error(f"[admin] copyright complaints list failed: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to fetch copyright complaints: {str(e)}")


@api_router.put("/admin/copyright/complaints/{complaint_id}")
def admin_update_copyright_complaint(
    complaint_id: int,
    body: CopyrightComplaintUpdate,
    x_admin_key: str = Header(None, alias="X-ADMIN-KEY"),
    auth_id: str = Query(..., description="Admin auth_id"),
):
    """
    Admin reviews and updates copyright complaint.
    Protected by X-ADMIN-KEY.
    """
    admin_key = os.environ.get("ADMIN_DASH_KEY")
    if not admin_key or not x_admin_key or x_admin_key != admin_key:
        raise HTTPException(status_code=401, detail="Invalid or missing admin key")

    # Fetch complaint
    try:
        complaint_resp = supabase.table("copyright_complaints").select("*").eq("id", complaint_id).single().execute()
        complaint = complaint_resp.data
        if not complaint:
            raise HTTPException(status_code=404, detail="Copyright complaint not found")
    except Exception as e:
        logging.error(f"[admin] copyright complaint fetch failed: {e}")
        raise HTTPException(status_code=404, detail="Copyright complaint not found")

    # Build update
    update_data = {"updated_at": datetime.now(timezone.utc).isoformat()}
    
    if body.status:
        update_data["status"] = body.status
        update_data["reviewed_by"] = auth_id
        update_data["reviewed_at"] = datetime.now(timezone.utc).isoformat()
    
    if body.admin_notes:
        update_data["admin_notes"] = body.admin_notes
    
    if body.action_taken:
        update_data["action_taken"] = body.action_taken

    # Update complaint
    try:
        supabase.table("copyright_complaints").update(update_data).eq("id", complaint_id).execute()
    except Exception as e:
        logging.error(f"[admin] copyright complaint update failed: {e}")
        raise HTTPException(status_code=500, detail="Failed to update copyright complaint")

    # Send notification to complainant
    if complaint.get("complainant_auth_id"):
        try:
            create_notification(
                user_auth_id=complaint.get("complainant_auth_id"),
                notification_type="copyright_reviewed",
                title="Copyright Complaint Reviewed",
                message=f"Your copyright complaint #{complaint_id} has been reviewed. Status: {body.status}",
                metadata={"complaint_id": complaint_id, "status": body.status}
            )
        except Exception as e:
            logging.warning(f"[admin] copyright notification failed: {e}")

    # Queue email
    _queue_email_notification(
        email_type="copyright_reviewed",
        recipient_email=complaint.get("complainant_email"),
        recipient_auth_id=complaint.get("complainant_auth_id"),
        subject=f"Copyright Complaint #{complaint_id} - Update",
        body=f"Your copyright complaint has been reviewed. Status: {body.status}. {body.action_taken or ''}",
        metadata={"complaint_id": complaint_id}
    )

    return {"success": True, "complaint_id": complaint_id}


# ==================== TASK 5: ADMIN LEGAL PAGE EDITOR ====================

@api_router.put("/admin/legal/{slug}")
def admin_update_legal_page(
    slug: str,
    body: LegalPageUpdate,
    x_admin_key: str = Header(None, alias="X-ADMIN-KEY"),
):
    """
    Admin updates legal page content.
    Protected by X-ADMIN-KEY.
    """
    admin_key = os.environ.get("ADMIN_DASH_KEY")
    if not admin_key or not x_admin_key or x_admin_key != admin_key:
        raise HTTPException(status_code=401, detail="Invalid or missing admin key")

    # Validate slug
    valid_slugs = ["privacy", "terms", "community-guidelines", "refund-policy"]
    if slug not in valid_slugs:
        raise HTTPException(status_code=400, detail=f"Invalid slug. Must be one of: {valid_slugs}")

    # Update legal page
    try:
        update_data = {
            "content": body.content,
            "last_updated": datetime.now(timezone.utc).isoformat(),
        }
        
        resp = supabase.table("legal_pages").update(update_data).eq("slug", slug).execute()
        
        if not resp.data:
            raise HTTPException(status_code=404, detail=f"Legal page '{slug}' not found")

        return {
            "success": True,
            "slug": slug,
            "message": "Legal page updated successfully"
        }

    except Exception as e:
        logging.error(f"[admin] legal page update failed: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to update legal page: {str(e)}")


# ==================== TASK 6: EMAIL NOTIFICATION QUEUE ====================

def _queue_email_notification(
    email_type: str,
    recipient_email: str,
    subject: str,
    body: str,
    recipient_auth_id: Optional[str] = None,
    metadata: Optional[Dict] = None,
    html_body: Optional[str] = None,
):
    """
    Queue an email notification for async sending.
    This is a helper function - actual email sending would be done by a worker process.
    """
    try:
        insert_data = {
            "email_type": email_type,
            "recipient_email": recipient_email[:255],
            "recipient_auth_id": recipient_auth_id,
            "subject": subject[:255],
            "body": body,
            "html_body": html_body,
            "metadata": metadata,
            "status": "pending",
            "created_at": datetime.now(timezone.utc).isoformat(),
        }
        
        supabase.table("email_notifications").insert(insert_data).execute()
        logging.info(f"[email] queued {email_type} to {recipient_email}")
    except Exception as e:
        logging.error(f"[email] failed to queue notification: {e}")


# Enhanced notification hooks for email
def create_notification_with_email(
    user_auth_id: str,
    notification_type: str,
    title: str,
    message: str,
    metadata: Optional[Dict] = None,
):
    """
    Create in-app notification AND queue email for important events.
    """
    # Create in-app notification
    create_notification(user_auth_id, notification_type, title, message, metadata)
    
    # Fetch user email
    try:
        user_resp = supabase.table("users").select("email, name").eq("auth_id", user_auth_id).single().execute()
        user = user_resp.data
        
        if user and user.get("email"):
            # Queue email for specific notification types
            email_types = [
                "support_reply",
                "report_reviewed",
                "kyc_approved",
                "kyc_rejected",
                "dispute_opened",
                "dispute_resolved",
            ]
            
            if notification_type in email_types:
                _queue_email_notification(
                    email_type=notification_type,
                    recipient_email=user["email"],
                    recipient_auth_id=user_auth_id,
                    subject=title,
                    body=message,
                    metadata=metadata
                )
    except Exception as e:
        logging.warning(f"[email] failed to queue email for notification: {e}")


# Include the router in the main app
try:
    # Phase 5 - register KYC routes onto api_router before include
    try:
        from kyc_routes import register_kyc_routes
        register_kyc_routes(api_router, supabase, os.environ.get("ADMIN_DASH_KEY", ""))
        logging.info("[startup] KYC routes registered")
    except Exception as _ke:
        import traceback as _kt
        logging.warning("[startup] KYC routes NOT registered: %s\n%s", _ke, _kt.format_exc())

    register_consultation_routes(api_router, supabase)
    logging.info("[startup] certification, consultation, conversation, and invoice routes registered")

    try:
        from locations_routes import register_location_routes
        register_location_routes(api_router, supabase)
        logging.info("[startup] location routes registered")
    except Exception as _le:
        logging.warning("[startup] location routes NOT registered: %s", _le)

    try:
        from monetization_routes import register_monetization_routes
        register_monetization_routes(api_router, supabase)
        logging.info("[startup] promotion routes registered")
    except Exception as _me:
        logging.warning("[startup] promotion routes NOT registered: %s", _me)

    try:
        from staff_gateway import register_staff_routes
        from consultation_routes import _admin_key as _owner_key_dep
        register_staff_routes(api_router, supabase, _owner_key_dep)
        logging.info("[startup] staff routes registered")
    except Exception as _st:
        logging.warning(f"[startup] staff routes NOT registered: {_st}")

    try:
        from ad_routes import register_ad_routes
        register_ad_routes(api_router, supabase)
        logging.info("[startup] ad routes registered")
    except Exception as _ad:
        logging.warning(f"[startup] ad routes NOT registered: {_ad}")

    try:
        from background_routes import register_background_routes
        register_background_routes(api_router, supabase)
        logging.info("[startup] background routes registered")
    except Exception as _bg:
        logging.warning(f"[startup] background routes NOT registered: {_bg}")

    try:
        from admin_alerts_routes import register_admin_alert_routes
        register_admin_alert_routes(api_router, supabase)
    except Exception as e:
        logging.warning(f"admin alert routes not loaded: {e}")

    try:
        from auth_email_routes import register_auth_email_routes
        register_auth_email_routes(api_router, supabase)
    except Exception as e:
        logging.warning(f"auth email routes not loaded: {e}")

    try:
        from event_quote_routes import register_event_quote_routes
        register_event_quote_routes(api_router, supabase, lambda: float(_load_withdrawal_fee_settings().get("booking_commission_percentage") or 0), _load_withdrawal_fee_settings)
    except Exception as e:
        logging.warning(f"event quote routes not loaded: {e}")

    try:
        from vat_fees import register_fee_routes
        from consultation_routes import _current_auth_id as _fee_auth
        register_fee_routes(api_router, supabase, _load_withdrawal_fee_settings, _fee_auth)
    except Exception as e:
        logging.warning(f"fee routes not loaded: {e}")

    try:
        from tip_routes import register_tip_routes
        register_tip_routes(api_router, supabase)
    except Exception as e:
        logging.warning(f"tip routes not loaded: {e}")

    try:
        from onboarding_routes import register_onboarding_routes
        register_onboarding_routes(api_router, supabase)
    except Exception as e:
        logging.warning(f"onboarding routes not loaded: {e}")

    try:
        from custom_request_routes import register_custom_request_routes
        register_custom_request_routes(api_router, supabase)
    except Exception as e:
        logging.warning(f"custom request routes not loaded: {e}")

    try:
        from travel_rate_routes import register_travel_rate_routes
        register_travel_rate_routes(api_router, supabase)
    except Exception as e:
        logging.warning(f"travel rate routes not loaded: {e}")

    try:
        from bundle_routes import register_bundle_routes
        register_bundle_routes(api_router, supabase, parse_service_record)
    except Exception as e:
        logging.warning(f"bundle routes not loaded: {e}")

    try:
        from shop_bundle_routes import register_shop_bundle_routes
        register_shop_bundle_routes(api_router, supabase, parse_product_record)
    except Exception as e:
        logging.warning(f"shop bundle routes not loaded: {e}")

    try:
        from account_deletion import register_deletion_routes
        register_deletion_routes(api_router, supabase)
    except Exception as e:
        logging.warning(f"deletion routes not loaded: {e}")

    try:
        from prefs_routes import register_prefs_routes
        register_prefs_routes(api_router, supabase)
        logging.info("[startup] dashboard prefs routes registered")
    except Exception as _pf:
        logging.warning(f"[startup] dashboard prefs routes NOT registered: {_pf}")

    try:
        from username_routes import register_username_routes
        register_username_routes(api_router, supabase)
        logging.info("[startup] username routes registered")
    except Exception as _un:
        logging.warning(f"[startup] username routes NOT registered: {_un}")

    try:
        from email_check_routes import register_email_check_routes
        register_email_check_routes(api_router, supabase)
        logging.info("[startup] email check routes registered")
    except Exception as _ec:
        logging.warning(f"[startup] email check routes NOT registered: {_ec}")

    try:
        from admin_details_routes import register_admin_detail_routes
        register_admin_detail_routes(api_router, supabase)
        logging.info("[startup] admin detail routes registered")
    except Exception as _ad:
        logging.warning("[startup] admin detail routes NOT registered: %s", _ad)

    try:
        from earnings_routes import register_earnings_routes
        register_earnings_routes(api_router, supabase, check_table_exists)
        logging.info("[startup] earnings routes registered")
    except Exception as _ee:
        logging.warning("[startup] earnings routes NOT registered: %s", _ee)

    try:
        from creator_routes import register_creator_routes
        register_creator_routes(api_router, supabase, create_notification, customer_confirm_completion, CustomerConfirmBody, _confirmer_of)
        logging.info("[startup] creator routes registered")
    except Exception as _ce:
        logging.warning("[startup] creator routes NOT registered: %s", _ce)

    try:
        from group_routes import register_group_routes
        register_group_routes(api_router, supabase, create_booking, pay_booking_with_wallet, BookingCreate, create_notification, _get_available_slots_internal)
        logging.info("[startup] group routes registered")
    except Exception as _ge:
        logging.warning("[startup] group routes NOT registered: %s", _ge)

    try:
        from reschedule_routes import register_reschedule_routes
        register_reschedule_routes(api_router, supabase, _get_available_slots_internal)
        logging.info("[startup] reschedule routes registered")
    except Exception as _re:
        logging.warning("[startup] reschedule routes NOT registered: %s", _re)

    try:
        from events_routes import register_events_routes
        register_events_routes(api_router, supabase)
        logging.info("[startup] events routes registered")
    except Exception as _ev:
        logging.warning("[startup] events routes NOT registered: %s", _ev)

    try:
        from payout_routes import register_payout_routes
        from consultation_routes import _current_auth_id as _po_auth
        register_payout_routes(api_router, supabase, _po_auth, create_notification)
        logging.info("[startup] payout routes registered")
    except Exception as _po:
        logging.warning("[startup] payout routes NOT registered: %s", _po)

    try:
        from countries_routes import register_countries_routes
        from consultation_routes import _admin_key as _co_admin, _current_auth_id as _co_auth
        register_countries_routes(api_router, supabase, _co_admin, _co_auth)
        logging.info("[startup] countries routes registered")
    except Exception as _co:
        logging.warning("[startup] countries routes NOT registered: %s", _co)

    try:
        from provider_growth_routes import register_provider_growth_routes
        from consultation_routes import _current_auth_id as _pg_auth
        app.state.run_growth_refresh = register_provider_growth_routes(api_router, supabase, _pg_auth, create_notification)
        logging.info("[startup] provider growth routes registered")
    except Exception as _pg:
        logging.warning("[startup] provider growth routes NOT registered: %s", _pg)

    try:
        from ai_routes import register_ai_routes
        from consultation_routes import _current_auth_id as _ai_auth
        register_ai_routes(api_router, supabase, _ai_auth)
        logging.info("[startup] ai routes registered")
    except Exception as _ai:
        logging.warning("[startup] ai routes NOT registered: %s", _ai)

    try:
        from safety_routes import register_safety_routes
        from consultation_routes import _admin_key as _sf_admin_key, _current_auth_id as _sf_auth
        import email_service as _sf_email
        app.state.run_safety_checks = register_safety_routes(api_router, supabase, _sf_admin_key, _sf_auth, create_notification, _sf_email.send_email)
        logging.info("[startup] safety routes registered")
    except Exception as _sf:
        logging.warning("[startup] safety routes NOT registered: %s", _sf)

    try:
        from profile_extras_routes import register_profile_extras_routes
        from consultation_routes import _current_auth_id as _pe_auth, _admin_key as _pe_admin
        register_profile_extras_routes(api_router, supabase, _pe_admin, _pe_auth)
        logging.info("[startup] profile extras routes registered")
    except Exception as _pe:
        logging.warning("[startup] profile extras routes NOT registered: %s", _pe)

    try:
        from session_routes import register_session_routes
        from consultation_routes import _current_auth_id as _ss_auth
        register_session_routes(api_router, supabase, _ss_auth, create_notification)
        logging.info("[startup] session routes registered")
    except Exception as _ss:
        logging.warning("[startup] session routes NOT registered: %s", _ss)

    try:
        from home_sections_routes import register_home_sections_routes
        register_home_sections_routes(api_router, supabase)
        logging.info("[startup] home sections routes registered")
    except Exception as _hs:
        logging.warning("[startup] home sections routes NOT registered: %s", _hs)

    try:
        from presence_routes import register_presence_routes
        from consultation_routes import _current_auth_id as _pr_auth
        register_presence_routes(api_router, supabase, _pr_auth)
        logging.info("[startup] presence routes registered")
    except Exception as _pr:
        logging.warning("[startup] presence routes NOT registered: %s", _pr)

    try:
        from shop_payouts_routes import register_shop_payout_routes
        from consultation_routes import _admin_key as _sp_admin_key, _current_auth_id as _sp_auth
        register_shop_payout_routes(api_router, supabase, _sp_admin_key, _credit_wallet, create_notification, _load_withdrawal_fee_settings, _sp_auth)
        logging.info("[startup] shop payout routes registered")
    except Exception as _sp:
        logging.warning("[startup] shop payout routes NOT registered: %s", _sp)

    try:
        from themes_routes import register_themes_routes
        from consultation_routes import _admin_key as _themes_admin_key
        register_themes_routes(api_router, supabase, _themes_admin_key)
        logging.info("[startup] themes routes registered")
    except Exception as _th:
        logging.warning("[startup] themes routes NOT registered: %s", _th)

    try:
        from broadcast_routes import register_broadcast_routes
        register_broadcast_routes(api_router, supabase)
        logging.info("[startup] broadcast routes registered")
    except Exception as _be:
        logging.warning("[startup] broadcast routes NOT registered: %s", _be)

    try:
        from official_shop_routes import register_official_routes
        register_official_routes(api_router, supabase, _credit_wallet, lambda: float(_load_withdrawal_fee_settings().get("shop_commission_percentage") or 0))
        logging.info("[startup] official shop / provider inventory routes registered")
    except Exception as _oe:
        logging.warning("[startup] official shop routes NOT registered: %s", _oe)

    try:
        from dropship_routes import register_dropship_routes
        register_dropship_routes(api_router, supabase)
        logging.info("[startup] dropship routes registered")
    except Exception as _de:
        logging.warning("[startup] dropship routes NOT registered: %s", _de)

    try:
        from game_routes import register_game_routes
        register_game_routes(api_router, supabase)
    except Exception as e:
        logging.warning(f"game routes not loaded: {e}")

    try:
        from feedback_routes import register_feedback_routes
        register_feedback_routes(api_router, supabase)
        logging.info("[startup] feedback routes registered")
    except Exception as _fe:
        logging.warning("[startup] feedback routes NOT registered: %s", _fe)

    from push_and_public import register_push_and_public
    register_push_and_public(app, api_router, supabase)

    app.include_router(api_router)
    logging.info("[startup] api_router included successfully (%d routes)", len(api_router.routes))
except Exception as _e:
    import traceback as _tb
    logging.error("[startup] FAILED to include api_router: %s\n%s", _e, _tb.format_exc())
    raise

from contact_guard import check_json_payload as _check_json_payload, CONTACT_POLICY_MESSAGE as _CONTACT_MSG


class ContactGuardMiddleware:
    """
    Pure ASGI middleware (no BaseHTTPMiddleware): buffers JSON request bodies, blocks phone numbers / emails /
    socials / links in bios, posts, comments, reviews, notes and listings, then replays the body untouched.
    Any internal problem lets the request through unchanged.
    """

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or scope.get("method") not in ("POST", "PUT", "PATCH"):
            return await self.app(scope, receive, send)
        headers = {k.lower(): v for k, v in scope.get("headers", [])}
        if b"json" not in headers.get(b"content-type", b"").lower():
            return await self.app(scope, receive, send)

        chunks, more = [], True
        while more:
            message = await receive()
            if message["type"] != "http.request":  # disconnect
                return await self.app(scope, receive, send)
            chunks.append(message.get("body", b""))
            more = message.get("more_body", False)
        body = b"".join(chunks)

        try:
            field = _check_json_payload(scope.get("path", ""), body, is_admin=b"x-admin-key" in headers)
        except Exception as e:
            logging.warning(f"[contact_guard] skipped: {e}")
            field = None
        if field:
            import json as _json
            payload = _json.dumps({"detail": _CONTACT_MSG.replace("Message not sent.", f"Could not save ({field}).")}).encode()
            await send({"type": "http.response.start", "status": 422,
                        "headers": [(b"content-type", b"application/json"), (b"content-length", str(len(payload)).encode())]})
            await send({"type": "http.response.body", "body": payload})
            return

        sent = {"done": False}

        async def replay():
            if not sent["done"]:
                sent["done"] = True
                return {"type": "http.request", "body": body, "more_body": False}
            return await receive()

        await self.app(scope, replay, send)


app.add_middleware(ContactGuardMiddleware)

try:
    from auth_guard import make_guard as _make_auth_guard
    app.add_middleware(_make_auth_guard(supabase))
    logging.info("[startup] auth guard active (mode=%s)", os.environ.get("AUTH_GUARD_MODE", "enforce"))
except Exception as _ag:  # never start without telling the owner
    logging.error("[startup] AUTH GUARD NOT ACTIVE: %s", _ag)

try:
    from staff_gateway import make_gateway as _make_staff_gateway
    app.add_middleware(_make_staff_gateway(supabase))
    logging.info("[startup] staff roles gateway active")
except Exception as _sg:
    logging.error("[startup] STAFF GATEWAY NOT ACTIVE: %s", _sg)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=os.environ.get('CORS_ORIGINS', '*').split(','),
    allow_methods=["*"],
    allow_headers=["*"],
)


# Speed: compress JSON responses (typically 5-10x smaller on slow mobile networks), and log any
# request slower than SLOW_REQUEST_MS (default 1500) so the slow endpoints show up in the Railway logs.
from starlette.middleware.gzip import GZipMiddleware


class SlowRequestLogger:
    def __init__(self, app):
        self.app = app
        self.limit = float(os.environ.get("SLOW_REQUEST_MS", "1500")) / 1000.0

    async def __call__(self, scope, receive, send):
        if scope.get("type") != "http":
            return await self.app(scope, receive, send)
        t0 = _clock.time()
        status_holder = {"code": 0}

        async def _send(message):
            if message.get("type") == "http.response.start":
                status_holder["code"] = message.get("status", 0)
            await send(message)

        try:
            await self.app(scope, receive, _send)
        finally:
            took = _clock.time() - t0
            if took >= self.limit:
                logging.warning("[slow] %s %s -> %s in %.1fs", scope.get("method"), scope.get("path"), status_holder["code"], took)


app.add_middleware(GZipMiddleware, minimum_size=1000)
app.add_middleware(SlowRequestLogger)

# ====================================================================
# DIAGNOSTIC ENDPOINTS + GLOBAL EXCEPTION HANDLER
# Added for Railway 502 root-cause investigation. Safe, additive only.
# ====================================================================
import traceback as _diag_tb
from fastapi import Request as _DiagRequest
from fastapi.responses import JSONResponse as _DiagJSONResponse

@app.get("/health")
async def diag_health():
    """Lightweight liveness probe. No DB, no auth."""
    return {"status": "ok"}

@app.get("/debug/env")
async def diag_env():
    """Reports presence (not values) of critical env vars. Never returns secrets."""
    return {
        "supabase_url_present": bool(os.environ.get("SUPABASE_URL")),
        "supabase_key_present": bool(os.environ.get("SUPABASE_SERVICE_ROLE_KEY")),
        "cors_origins_present": bool(os.environ.get("CORS_ORIGINS")),
        "port_env": os.environ.get("PORT"),
    }

@app.exception_handler(Exception)
async def diag_global_exception_handler(request: _DiagRequest, exc: Exception):
    """Catches any unhandled exception and emits the full traceback to logs.
    Routes that already raise HTTPException are NOT affected (FastAPI handles
    those before reaching this handler)."""
    tb_str = _diag_tb.format_exc()
    logging.error(
        "[unhandled_exception] path=%s method=%s type=%s msg=%s\n%s",
        request.url.path, request.method, type(exc).__name__, str(exc), tb_str,
    )
    # Unhandled errors bypass CORSMiddleware, and a response without CORS headers shows up in the
    # browser as a bare "Network Error". Add the header so the real message reaches the app.
    origin = request.headers.get("origin")
    headers = {"Access-Control-Allow-Origin": origin, "Vary": "Origin", "Access-Control-Allow-Credentials": "true"} if origin else {}
    return _DiagJSONResponse(
        status_code=500,
        content={
            "detail": f"Server error: {type(exc).__name__}: {str(exc)[:200]}",
            "exception_type": type(exc).__name__,
            "exception_message": str(exc),
        },
        headers=headers,
    )

# Startup port + env diagnostic - prints once at boot so Railway logs show
# exactly what uvicorn bound to vs what $PORT contained.
@app.on_event("startup")
async def diag_startup_env_dump():
    logging.info(
        "[startup-diag] PORT=%r SUPABASE_URL_present=%s SUPABASE_KEY_present=%s CORS_ORIGINS=%r",
        os.environ.get("PORT"),
        bool(os.environ.get("SUPABASE_URL")),
        bool(os.environ.get("SUPABASE_SERVICE_ROLE_KEY")),
        os.environ.get("CORS_ORIGINS"),
    )
# ====================================================================

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)


# ====================================================================
# APSCHEDULER - lightweight in-app reminder automation
# ====================================================================
# Runs scan_and_create_reminders() every 5 minutes.
# coalesce=True: if multiple runs are missed (e.g., during restart), only one
#   make-up run is executed.
# max_instances=1: never run two scans concurrently.
# misfire_grace_time: still run within grace if job was delayed.

_reminder_scheduler = None


@app.on_event("startup")
async def _start_reminder_scheduler():
    """Start APScheduler on app startup. Reminder job runs every 5 minutes."""
    global _reminder_scheduler
    try:
        from apscheduler.schedulers.asyncio import AsyncIOScheduler

        if _reminder_scheduler is not None:
            logger.info("[reminder_scheduler] already running, skipping start")
            return

        scheduler = AsyncIOScheduler(timezone="Africa/Lagos")
        # Run booking reminders every 5 minutes
        scheduler.add_job(
            scan_and_create_reminders,
            "interval",
            minutes=5,
            args=[supabase, create_notification],
            id="booking_reminders_job",
            coalesce=True,
            max_instances=1,
            misfire_grace_time=300,
            replace_existing=True,
        )
        # Release held event-quote payments that were delivered/finished and not disputed (hourly)
        try:
            from event_quote_routes import run_event_auto_release
            scheduler.add_job(
                run_event_auto_release,
                "interval",
                minutes=60,
                id="event_auto_release_job",
                coalesce=True,
                max_instances=1,
                replace_existing=True,
            )
        except Exception as _er:
            logger.warning("[event_auto_release] not scheduled: %s", _er)
        # Run no-show finalization every 5 minutes (lightweight, idempotent)
        scheduler.add_job(
            finalize_expired_no_shows,
            "interval",
            minutes=5,
            args=[supabase, _release_escrow_to_provider, _refund_escrow_to_customer, create_notification],
            id="no_show_finalize_job",
            coalesce=True,
            max_instances=1,
            misfire_grace_time=300,
            replace_existing=True,
        )
        scheduler.add_job(
            booking_lifecycle.run_lifecycle,
            "interval",
            minutes=1,
            args=[supabase, create_notification, _release_escrow_to_provider, _refund_if_paid],
            id="booking_lifecycle_job",
            coalesce=True,
            max_instances=1,
            misfire_grace_time=120,
            replace_existing=True,
        )
        _safety_job = getattr(app.state, "run_safety_checks", None)
        if _safety_job:
            scheduler.add_job(
                _safety_job, "interval", minutes=1, id="safety_check_job",
                coalesce=True, max_instances=1, misfire_grace_time=120, replace_existing=True,
            )
        _growth_job = getattr(app.state, "run_growth_refresh", None)
        if _growth_job:
            scheduler.add_job(
                _growth_job, "interval", hours=6, id="growth_refresh_job",
                coalesce=True, max_instances=1, misfire_grace_time=600, replace_existing=True,
            )
        scheduler.start()
        _reminder_scheduler = scheduler
        logger.info("[scheduler] started - booking reminders + no-show finalization (every 5 min)")
    except Exception as e:
        logger.warning(f"[reminder_scheduler] failed to start: {e}")


@app.on_event("shutdown")
async def _stop_reminder_scheduler():
    """Stop APScheduler cleanly on shutdown."""
    global _reminder_scheduler
    try:
        if _reminder_scheduler is not None:
            _reminder_scheduler.shutdown(wait=False)
            _reminder_scheduler = None
            logger.info("[reminder_scheduler] stopped")
    except Exception as e:
        logger.warning(f"[reminder_scheduler] error during shutdown: {e}")
