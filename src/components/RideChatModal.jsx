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

  const markAsRead = useCallback((oid) => {
    if (!oid) return;
    try {
      localStorage.setItem(`mazar_chat_last_read_${oid}`, new Date().toISOString());
    } catch (_) {}
    if (onMessagesRead) {
      onMessagesRead(oid);
    }
  }, [onMessagesRead]);

  const fetchMessages = useCallback(async ({ silent = false, incremental = false } = {}) => {
    if (!orderId) return;
    if (!silent) setIsLoading(true);
    try {
      const useIncremental = incremental && !!lastCreatedAtRef.current;
      let query = supabase
        .from('ride_messages')
        .select('*')
        .eq('order_id', orderId)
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
            markAsRead(orderId);
            setTimeout(() => endRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
          }
        } else {
          setMessages(data);
          markAsRead(orderId);
          setTimeout(() => endRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
        }
      } else if (!useIncremental && data) {
        setMessages([]);
        markAsRead(orderId);
      }
    } finally {
      if (!silent) setIsLoading(false);
    }
  }, [orderId, currentUserRole, markAsRead]);

  useEffect(() => {
    seenIdsRef.current = new Set();
    lastCreatedAtRef.current = null;
    setMessages([]);
  }, [orderId]);

  useEffect(() => {
    if (!isOpen || !orderId) return;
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
          if (event?.data?.type === 'chat-message' && (!event.data?.detail?.orderId || event.data.detail.orderId === orderId)) {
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
  }, [isOpen, orderId, currentUserRole, fetchMessages]);

  if (!isOpen) return null;

  const handleSend = async (e) => {
    e.preventDefault();
    const cleanText = text.trim();
    if (!cleanText || !orderId || isSending) return;

    setIsSending(true);
    try {
      const { data, error } = await supabase
        .from('ride_messages')
        .insert([
          {
            order_id: orderId,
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
        setMessages((prev) => (prev.some((m) => m.id === data.id) ? prev : [...prev, data]));
        markAsRead(orderId);
        setTimeout(() => endRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
      }

      notifyLocalTabs('chat-message', { orderId });

      if (otherUserId) {
        sendPushNotification({
          title: `💬 رسالة جديدة من ${currentUserName || (currentUserRole === 'driver' ? 'السائق' : 'المعتمر')}`,
          message: cleanText,
          targetUserId: otherUserId,
          targetUrl: '/',
          data: { orderId, type: 'chat_message' },
        }).catch(() => {});
      }
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[180] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4" dir="rtl">
      <div className="bg-white rounded-3xl w-full max-w-md shadow-2xl overflow-hidden flex flex-col max-h-[85vh] border border-orange-100">
        {/* Header */}
        <div className="bg-gradient-to-r from-orange-500 to-red-500 text-white p-4 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <MessageCircle size={20} className="shrink-0" />
            <div className="min-w-0">
              <h3 className="font-black text-base">محادثة الرحلة</h3>
              <p className="text-[11px] text-orange-100 font-bold truncate">
                مع {otherUserName || (currentUserRole === 'driver' ? 'المعتمر' : 'السائق')}
              </p>
              {tripSummary && (
                <p className="text-[10px] text-white/85 font-bold truncate mt-0.5">
                  {tripSummary}
                </p>
              )}
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => fetchMessages()}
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
        <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-orange-50/30 min-h-[260px]">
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
                <div key={m.id} className={`flex flex-col ${isMine ? 'items-start' : 'items-end'}`}>
                  <div
                    className={`max-w-[80%] px-4 py-2.5 rounded-2xl text-sm font-bold shadow-xs ${
                      isMine
                        ? 'bg-orange-500 text-white rounded-tr-sm'
                        : 'bg-white text-gray-800 border border-gray-200 rounded-tl-sm'
                    }`}
                  >
                    <p className="leading-relaxed break-words">{m.message}</p>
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
        <form onSubmit={handleSend} className="p-3 bg-white border-t border-gray-100 flex items-center gap-2">
          <input
            type="text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="اكتب رسالتك هنا..."
            className="flex-1 bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-sm font-bold outline-none focus:border-orange-500"
          />
          <button
            type="submit"
            disabled={isSending || !text.trim()}
            className="bg-orange-500 hover:bg-orange-600 text-white p-3 rounded-xl transition disabled:opacity-50"
          >
            <Send size={18} />
          </button>
        </form>
      </div>
    </div>
  );
}
