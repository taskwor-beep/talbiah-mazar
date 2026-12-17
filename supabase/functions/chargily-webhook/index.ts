import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { crypto } from "https://deno.land/std@0.168.0/crypto/mod.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.3";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, signature',
};

function cleanSecret(val: string | undefined | null): string {
  return (val || '').trim().replace(/^["']|["']$/g, '');
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const CHARGILY_SECRET = cleanSecret(Deno.env.get('CHARGILY_SECRET_KEY'));
    if (!CHARGILY_SECRET) {
      return new Response('CHARGILY_SECRET_KEY is not configured', { status: 500, headers: corsHeaders });
    }

    const signature = req.headers.get('signature');
    if (!signature) {
      return new Response('No signature provided', { status: 400, headers: corsHeaders });
    }

    const payload = await req.text();

    const encoder = new TextEncoder();
    const key = await crypto.subtle.importKey(
      "raw",
      encoder.encode(CHARGILY_SECRET),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["verify"]
    );

    const signatureBytes = new Uint8Array(signature.match(/[\da-f]{2}/gi)?.map((h) => parseInt(h, 16)) || []);
    const isValid = await crypto.subtle.verify("HMAC", key, signatureBytes, encoder.encode(payload));

    if (!isValid) {
      return new Response('Invalid signature', { status: 403, headers: corsHeaders });
    }

    const event = JSON.parse(payload);
    const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
    const supabaseKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
    const supabase = createClient(supabaseUrl, supabaseKey);

    let bookingId: string | null = null;
    if (Array.isArray(event?.data?.metadata)) {
      const metaObj = event.data.metadata.find((m: any) => m.booking_id);
      if (metaObj) bookingId = metaObj.booking_id;
    } else if (event?.data?.metadata?.booking_id) {
      bookingId = event.data.metadata.booking_id;
    }

    if (bookingId) {
      if (event.type === 'checkout.paid') {
        const { data: orderRow } = await supabase
          .from('orders')
          .select('status')
          .eq('id', bookingId)
          .maybeSingle();

        if (orderRow && !['cancelled', 'delivered'].includes(orderRow.status)) {
          const nextStatus = orderRow.status === 'driver_offered' ? 'accepted' : orderRow.status;
          const { error } = await supabase
            .from('orders')
            .update({
              status: nextStatus,
              payment_status: 'paid',
              payment_method: 'card',
            })
            .eq('id', bookingId);

          if (error) {
            return new Response('Failed to update order', { status: 500, headers: corsHeaders });
          }
        }
      } else if (['checkout.failed', 'checkout.canceled', 'checkout.expired'].includes(event.type)) {
        await supabase
          .from('orders')
          .update({ payment_status: 'failed' })
          .eq('id', bookingId)
          .neq('payment_status', 'paid');
      }
    }

    return new Response('Webhook processed successfully', { status: 200, headers: corsHeaders });
  } catch (error: any) {
    return new Response(`Error processing webhook: ${error.message}`, { status: 500, headers: corsHeaders });
  }
});
