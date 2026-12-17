import { serve } from "https://deno.land/std@0.192.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.3";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function cleanSecret(val: string | undefined | null): string {
  return (val || '').trim().replace(/^["']|["']$/g, '');
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const body = await req.json();
    const CHARGILY_SECRET_KEY = cleanSecret(Deno.env.get('CHARGILY_SECRET_KEY'));

    if (!CHARGILY_SECRET_KEY) {
      throw new Error('CHARGILY_SECRET_KEY is not configured in Supabase Secrets.');
    }

    const isLive = CHARGILY_SECRET_KEY.startsWith('live_');
    const chargilyApiBase = isLive
      ? 'https://pay.chargily.net/api/v2'
      : 'https://pay.chargily.net/test/api/v2';

    // =========================================================================
    // Action: Server-Side Payment Verification (eliminates client secret key)
    // =========================================================================
    if (body.action === 'verify') {
      const { checkoutId, orderId } = body;
      if (!checkoutId || !orderId) {
        return new Response(
          JSON.stringify({ error: 'Missing checkoutId or orderId' }),
          { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 400 }
        );
      }

      const verifyRes = await fetch(`${chargilyApiBase}/checkouts/${encodeURIComponent(checkoutId)}`, {
        headers: { 'Authorization': `Bearer ${CHARGILY_SECRET_KEY}` },
      });

      if (!verifyRes.ok) {
        const errText = await verifyRes.text();
        throw new Error(`Chargily verify error: ${verifyRes.status} - ${errText}`);
      }

      const checkoutData = await verifyRes.json();

      if (checkoutData.status === 'paid') {
        const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
        const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
        if (supabaseUrl && supabaseServiceKey) {
          const supabase = createClient(supabaseUrl, supabaseServiceKey);
          const { data: existingOrder } = await supabase
            .from('orders')
            .select('status')
            .eq('id', orderId)
            .maybeSingle();

          if (existingOrder && !['cancelled', 'delivered'].includes(existingOrder.status)) {
            const nextStatus = existingOrder.status === 'driver_offered' ? 'accepted' : existingOrder.status;
            await supabase
              .from('orders')
              .update({
                status: nextStatus,
                payment_method: 'card',
                payment_status: 'paid',
              })
              .eq('id', orderId);
          }
        }
      }

      return new Response(
        JSON.stringify({ ok: true, status: checkoutData.status, checkout: checkoutData }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 200 }
      );
    }

    // =========================================================================
    // Default Action: Create Chargily Checkout Session
    // =========================================================================
    const {
      bookingId,
      amount,
      successUrl,
      failureUrl,
      webhookEndpoint,
      customerName,
      customerEmail,
      customerPhone,
    } = body;

    // Fetch authoritative order amount from DB if possible
    let authoritativeAmount = Number(amount);
    const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
    if (bookingId && supabaseUrl && supabaseServiceKey) {
      try {
        const supabase = createClient(supabaseUrl, supabaseServiceKey);
        const { data: orderRow } = await supabase
          .from('orders')
          .select('total_amount')
          .eq('id', bookingId)
          .maybeSingle();
        if (orderRow && Number(orderRow.total_amount) >= 100) {
          authoritativeAmount = Number(orderRow.total_amount);
        }
      } catch (_) {}
    }

    const finalAmount = Math.round(authoritativeAmount);
    if (!finalAmount || finalAmount < 100) {
      throw new Error(`Amount must be at least 100 DZD. Received: ${finalAmount}`);
    }

    // 1. Optional Customer creation for pre-fill
    let customerId = undefined;
    try {
      const safeName = customerName && customerName.trim() !== '' ? customerName.trim() : 'عميل مزار';
      const safeEmail = customerEmail && customerEmail.includes('@') ? customerEmail.trim() : 'guest@mazar.app';
      const customerPayload: Record<string, any> = {
        name: safeName,
        email: safeEmail,
      };
      if (customerPhone && customerPhone.startsWith('+') && customerPhone.length >= 10) {
        customerPayload.phone = customerPhone;
      }

      const custRes = await fetch(`${chargilyApiBase}/customers`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${CHARGILY_SECRET_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(customerPayload),
      });

      if (custRes.ok) {
        const custData = await custRes.json();
        customerId = custData.id;
      }
    } catch (_) {}

    // 2. Create Checkout (allow both EDAHABIA & CIB by omitting restrictive payment_method)
    const payload: Record<string, any> = {
      amount: finalAmount,
      currency: 'dzd',
      success_url: successUrl,
      failure_url: failureUrl,
      webhook_endpoint: webhookEndpoint,
      metadata: [{ booking_id: bookingId }],
    };

    if (customerId) {
      payload.customer_id = customerId;
    }

    const response = await fetch(`${chargilyApiBase}/checkouts`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${CHARGILY_SECRET_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Chargily API Error: ${response.status} - ${errorText}`);
    }

    const data = await response.json();

    return new Response(
      JSON.stringify(data),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 200 }
    );
  } catch (error: any) {
    return new Response(
      JSON.stringify({ error: error.message }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 400 }
    );
  }
});
