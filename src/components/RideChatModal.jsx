import React, { useEffect, useState, useCallback, useRef } from 'react';
import { X, Send, RefreshCw, MessageCircle } from 'lucide-react';
import toast from 'react-hot-toast';
import { supabase } from '../lib/supabase';
import { sendPushNotification, notifyLocalTabs } from '../lib/onesignal';
import { playChatBell } from '../lib/sound';

export default function RideChatModal({
  isOpen,
  onClose,
  orderId,
  orderIds = null,
  partnerKey = null,
  driverId = null,
  currentUserId,
  currentUserName,
  currentUserRole,
  otherUserId,
  otherUserName,
  tripSummary = '',
  onMessagesRead = null,
}) {
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [tableMissing, setTableMissing] = useState(false);
  const endRef = useRef(null);
  const seenIdsRef = useRef(new Set());
  const lastCreatedAtRef = useRef(null);
  const resolvedOrderIdsRef = useRef([]);

  const effectivePartnerKey =
    partnerKey ||
    (otherUserId ? String(otherUserId) : null) ||
    (orderId ? String(orderId) : null);

  const resolveSharedOrderIds = useCallback(async () => {
    const baseIds = Array.isArray(orderIds) && orderIds.length > 0
      ? orderIds.filter(Boolean)
      : orderId
      ? [orderId]
      : [];

    if (Array.isArray(orderIds) && orderIds.length > 1) {
      resolvedOrderIdsRef.current = baseIds;
      return baseIds;
    }

    if (orderId && currentUserId && otherUserId) {
      try {
        let resolvedDriverRowId = driverId;
        if (!resolvedDriverRowId) {
          const driverUserId = currentUserRole === 'driver' ? currentUserId : otherUserId;
          const { data: dRow } = await supabase
            .from('drivers')
            .select('id')
            .eq('user_id', driverUserId)
            .limit(1)
            .maybeSingle();
          if (dRow?.id) resolvedDriverRowId = dRow.id;
        }

        const customerId = currentUserRole === 'pilgrim' ? currentUserId : otherUserId;
        if (resolvedDriverRowId && customerId) {
          const { data: sharedOrders } = await supabase
            .from('orders')
            .select('id')
            .eq('customer_id', customerId)
            .eq('driver_id', resolvedDriverRowId)
            .order('created_at', { ascending: false })
            .limit(40);

          if (sharedOrders && sharedOrders.length > 0) {
            const combined = [...sharedOrders.map((o) => o.id)];
            if (orderId && !combined.includes(orderId)) combined.unshift(orderId);
            resolvedOrderIdsRef.current = combined;
            return combined;
          }
        }
      } catch (_) {}
    }

    resolvedOrderIdsRef.current = baseIds;
    return baseIds;
  }, [orderId, orderIds, driverId, currentUserId, otherUserId, currentUserRole]);

  const markAsRead = useCallback((oids) => {
    const nowIso = new Date().toISOString();
    try {
      if (effectivePartnerKey) {
        localStorage.setItem(`mazar_chat_last_read_partner_${effectivePartnerKey}`, nowIso);
      }
      const idList = Array.isArray(oids) && oids.length > 0 ? oids : resolvedOrderIdsRef.current;
      (idList || []).forEach((oid) => {
        if (oid) localStorage.setItem(`mazar_chat_last_read_${oid}`, nowIso);
      });
    } catch (_) {}
    if (onMessagesRead) {
      onMessagesRead(orderId);
    }
  }, [effectivePartnerKey, orderId, onMessagesRead]);

  const fetchMessages = useCallback(async ({ silent = false, incremental = false } = {}) => {
    if (!orderId && (!Array.isArray(orderIds) || orderIds.length === 0)) return;
    if (!silent) setIsLoading(true);
    try {
      let activeIds = resolvedOrderIdsRef.current;
      if (!incremental || !activeIds || activeIds.length === 0) {
        activeIds = await resolveSharedOrderIds();
      }
      if (!activeIds || activeIds.length === 0) return;

      const useIncremental = incremental && !!lastCreatedAtRef.current;
      let query = supabase
        .from('ride_messages')
        .select('*')
        .in('order_id', activeIds)
        .order('created_at', { ascending: true });

      if (useIncremental) {
        query = query.gt('created_at', lastCreatedAtRef.current);
      }

      const { data, error } = await query;

      if (error) {
        if (error.code === '42P01' || error.message?.includes('ride_messages')) {
          setTableMissing(true);
        }
        return;
      }
      setTableMissing(false);
      if (data && data.length > 0) {
        const hadBaseline = seenIdsRef.current.size > 0;
        let incomingFromOther = false;
        const freshRows = [];
        data.forEach((m) => {
          if (!seenIdsRef.current.has(m.id)) {
            if (hadBaseline && m.sender_role !== currentUserRole) {
              incomingFromOther = true;
            }
            seenIdsRef.current.add(m.id);
            freshRows.push(m);
          }
        });

        const latestRow = data[data.length - 1];
        if (latestRow?.created_at) {
          lastCreatedAtRef.current = latestRow.created_at;
        }

        if (incomingFromOther) {
          playChatBell();
        }

        if (useIncremental) {
          if (freshRows.length > 0) {
            setMessages((prev) => {
              const existingIds = new Set(prev.map((p) => p.id));
              const toAppend = freshRows.filter((r) => !existingIds.has(r.id));
              return toAppend.length > 0 ? [...prev, ...toAppend] : prev;
            });
            markAsRead(activeIds);
            setTimeout(() => endRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
          }
        } else {
          setMessages(data);
          markAsRead(activeIds);
          setTimeout(() => endRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
        }
      } else if (!useIncremental && data) {
        setMessages([]);
        markAsRead(activeIds);
      }
    } finally {
      if (!silent) setIsLoading(false);
    }
  }, [orderId, orderIds, currentUserRole, resolveSharedOrderIds, markAsRead]);

  useEffect(() => {
    seenIdsRef.current = new Set();
    lastCreatedAtRef.current = null;
    resolvedOrderIdsRef.current = Array.isArray(orderIds) && orderIds.length > 0
      ? orderIds.filter(Boolean)
      : orderId
      ? [orderId]
      : [];
    setMessages([]);
  }, [orderId, effectivePartnerKey]);

  useEffect(() => {
    if (!isOpen || (!orderId && (!Array.isArray(orderIds) || orderIds.length === 0))) return;
    fetchMessages({ silent: false, incremental: false });

    const handlePushOrFocus = () => {
      if (document.visibilityState === 'visible') {
        fetchMessages({ silent: true, incremental: true });
      }
    };
    const handlePush = () => fetchMessages({ silent: true, incremental: true });

    window.addEventListener('mazar:push-received', handlePush);
    window.addEventListener('focus', handlePushOrFocus);

    let broadcastChannel = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        broadcastChannel = new BroadcastChannel('mazar-sync');
        broadcastChannel.onmessage = (event) => {
          const incomingOid = event?.data?.detail?.orderId;
          if (
            event?.data?.type === 'chat-message' &&
            (!incomingOid || resolvedOrderIdsRef.current.includes(incomingOid) || incomingOid === orderId)
          ) {
            fetchMessages({ silent: true, incremental: true });
          }
        };
      }
    } catch (_) {}

    const pollId = setInterval(() => {
      if (document.visibilityState === 'visible') {
        fetchMessages({ silent: true, incremental: true });
      }
    }, 5000);

    return () => {
      clearInterval(pollId);
      window.removeEventListener('mazar:push-received', handlePush);
      window.removeEventListener('focus', handlePushOrFocus);
      if (broadcastChannel) {
        try { broadcastChannel.close(); } catch (_) {}
      }
    };
  }, [isOpen, orderId, orderIds, currentUserRole, fetchMessages]);

  if (!isOpen) return null;

  const handleSend = async (e) => {
    e.preventDefault();
    const cleanText = text.trim();
    const targetOrderId = resolvedOrderIdsRef.current[0] || orderId;
    if (!cleanText || !targetOrderId || isSending) return;

    setIsSending(true);
    try {
      const { data, error } = await supabase
        .from('ride_messages')
        .insert([
          {
            order_id: targetOrderId,
            sender_id: currentUserId || null,
            sender_role: currentUserRole || 'pilgrim',
            sender_name: currentUserName || 'مستخدم مزار',
            message: cleanText,
          },
        ])
        .select()
        .single();

      if (error) {
        if (error.code === '42P01' || error.message?.includes('ride_messages')) {
          setTableMissing(true);
          toast.error('يرجى تشغيل ملف supabase_upgrade_v2.sql في Supabase لتفعيل المحادثة.');
        } else {
          toast.error('تعذر إرسال الرسالة: ' + error.message);
        }
        return;
      }

      setText('');
      if (data) {
        seenIdsRef.current.add(data.id);
        if (data.created_at) lastCreatedAtRef.current = data.created_at;
        setMessages((prev) => (prev.some((m) => m.id === data.id) ? prev : [...prev, data]));
        markAsRead(resolvedOrderIdsRef.current);
        setTimeout(() => endRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
      }

      notifyLocalTabs('chat-message', { orderId: targetOrderId });

      if (otherUserId) {
        sendPushNotification({
          title: `💬 رسالة جديدة من ${currentUserName || (currentUserRole === 'driver' ? 'السائق' : 'المعتمر')}`,
          message: cleanText,
          targetUserId: otherUserId,
          targetUrl: '/',
          data: { orderId: targetOrderId, type: 'chat_message' },
        }).catch(() => {});
      }
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[180] bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4" dir="rtl">
      <div className="bg-white w-full sm:max-w-md h-[92dvh] sm:h-auto sm:max-h-[85vh] rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden flex flex-col border border-orange-100 min-w-0">
        {/* Header */}
        <div className="bg-gradient-to-r from-orange-500 to-red-500 text-white p-4 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <MessageCircle size={20} className="shrink-0" />
            <div className="min-w-0 flex-1">
              <h3 className="font-black text-base truncate">
                المحادثة مع {otherUserName || (currentUserRole === 'driver' ? 'المعتمر' : 'السائق')}
              </h3>
              {tripSummary && (
                <p className="text-[11px] text-orange-100 font-bold truncate mt-0.5">
                  {tripSummary}
                </p>
              )}
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => fetchMessages({ silent: false, incremental: false })}
              className="p-2 rounded-full bg-white/15 hover:bg-white/25 transition"
              title="تحديث الرسائل"
            >
              <RefreshCw size={16} className={isLoading ? 'animate-spin' : ''} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-full bg-white/15 hover:bg-white/25 transition"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Messages */}
        <div className="flex-1 overflow-y-auto overflow-x-hidden p-3.5 sm:p-4 space-y-3 bg-orange-50/30 min-h-[240px]">
          {tableMissing ? (
            <div className="bg-amber-50 border border-amber-200 text-amber-800 rounded-2xl p-4 text-xs font-bold text-center">
              جدول المحادثات (`ride_messages`) غير مفعّل بعد في قاعدة البيانات. قم بتشغيل `supabase_upgrade_v2.sql` في Supabase SQL Editor.
            </div>
          ) : messages.length === 0 ? (
            <div className="text-center py-12 text-gray-400 text-xs font-bold">
              لا توجد رسائل بعد. ابدأ المحادثة هنا وسيصل تنبيه فوري للطرف الآخر!
            </div>
          ) : (
            messages.map((m) => {
              const isMine =
                (currentUserId && m.sender_id === currentUserId) ||
                m.sender_role === currentUserRole;
              return (
                <div key={m.id} className={`flex flex-col w-full min-w-0 ${isMine ? 'items-start' : 'items-end'}`}>
                  <div
                    className={`max-w-[82%] min-w-0 px-3.5 py-2.5 rounded-2xl text-sm font-bold shadow-xs break-words [overflow-wrap:anywhere] ${
                      isMine
                        ? 'bg-orange-500 text-white rounded-tr-sm'
                        : 'bg-white text-gray-800 border border-gray-200 rounded-tl-sm'
                    }`}
                  >
                    <p className="leading-relaxed break-words [overflow-wrap:anywhere]">{m.message}</p>
                    <span className={`block text-[10px] mt-1 ${isMine ? 'text-orange-100' : 'text-gray-400'}`}>
                      {m.created_at ? new Date(m.created_at).toLocaleTimeString('ar-DZ', { hour: '2-digit', minute: '2-digit' }) : ''}
                    </span>
                  </div>
                </div>
              );
            })
          )}
          <div ref={endRef} />
        </div>

        {/* Input */}
        <form onSubmit={handleSend} className="p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] bg-white border-t border-gray-100 flex items-center gap-2 w-full min-w-0 shrink-0">
          <input
            type="text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="اكتب رسالتك هنا..."
            className="flex-1 min-w-0 bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 text-sm font-bold outline-none focus:border-orange-500"
          />
          <button
            type="submit"
            disabled={isSending || !text.trim()}
            className="bg-orange-500 hover:bg-orange-600 text-white p-3 rounded-xl transition disabled:opacity-50 shrink-0"
          >
            <Send size={18} />
          </button>
        </form>
      </div>
    </div>
  );
}
