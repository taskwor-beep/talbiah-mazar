-- ====================================================================
-- Mazar App v2.1 Database Upgrade Script
-- Run this once in Supabase Dashboard -> SQL Editor -> Run
-- ====================================================================

-- 1. Driver Financial Settlements Table
CREATE TABLE IF NOT EXISTS public.driver_settlements (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    processed_at TIMESTAMP WITH TIME ZONE,
    driver_id UUID REFERENCES public.drivers(id) ON DELETE CASCADE,
    user_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
    amount_dzd DECIMAL(10,2) NOT NULL DEFAULT 0.00,
    ccp_number TEXT NOT NULL,
    notes TEXT,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected'))
);

-- 2. Ride Ratings Table
CREATE TABLE IF NOT EXISTS public.ride_ratings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    order_id UUID UNIQUE REFERENCES public.orders(id) ON DELETE CASCADE,
    driver_id UUID REFERENCES public.drivers(id) ON DELETE CASCADE,
    customer_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
    rating INTEGER NOT NULL CHECK (rating >= 1 AND rating <= 5),
    comment TEXT
);

-- 3. In-App Ride Chat Messages Table (Push-driven, no Realtime needed)
CREATE TABLE IF NOT EXISTS public.ride_messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    order_id UUID REFERENCES public.orders(id) ON DELETE CASCADE,
    sender_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
    sender_role TEXT NOT NULL DEFAULT 'pilgrim',
    sender_name TEXT,
    message TEXT NOT NULL
);

-- 4. Notifications Archive Table
CREATE TABLE IF NOT EXISTS public.notifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    user_id UUID REFERENCES public.users(id) ON DELETE CASCADE,
    role TEXT,
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    type TEXT DEFAULT 'info',
    is_read BOOLEAN DEFAULT FALSE
);

-- 5. Security Cleanup: Remove leaked OneSignal REST key stored in admin_settings
DELETE FROM public.admin_settings WHERE key = 'onesignal_notify';

-- 6. Ensure exchange_rate & platform_commission defaults exist
INSERT INTO public.admin_settings (key, value) VALUES
('platform_commission', '{"percentage": 10}'::jsonb)
ON CONFLICT (key) DO NOTHING;

-- 7. Enable RLS and Policies on New Tables + Delete Policies on Offers/Packages
ALTER TABLE public.driver_settlements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ride_ratings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ride_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Driver settlements access" ON public.driver_settlements;
CREATE POLICY "Driver settlements access" ON public.driver_settlements FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Ride ratings access" ON public.ride_ratings;
CREATE POLICY "Ride ratings access" ON public.ride_ratings FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Ride messages access" ON public.ride_messages;
CREATE POLICY "Ride messages access" ON public.ride_messages FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Notifications access" ON public.notifications;
CREATE POLICY "Notifications access" ON public.notifications FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Driver offers delete access" ON public.driver_offers;
CREATE POLICY "Driver offers delete access" ON public.driver_offers FOR DELETE USING (true);

DROP POLICY IF EXISTS "Driver packages delete access" ON public.driver_packages;
CREATE POLICY "Driver packages delete access" ON public.driver_packages FOR DELETE USING (true);

DROP POLICY IF EXISTS "Orders delete access" ON public.orders;
CREATE POLICY "Orders delete access" ON public.orders FOR DELETE USING (true);

-- 8. Performance Indexes
CREATE INDEX IF NOT EXISTS idx_driver_settlements_driver_id ON public.driver_settlements(driver_id);
CREATE INDEX IF NOT EXISTS idx_driver_settlements_status ON public.driver_settlements(status);
CREATE INDEX IF NOT EXISTS idx_ride_ratings_driver_id ON public.ride_ratings(driver_id);
CREATE INDEX IF NOT EXISTS idx_ride_messages_order_id ON public.ride_messages(order_id, created_at);
CREATE INDEX IF NOT EXISTS idx_notifications_user_id ON public.notifications(user_id, created_at DESC);
