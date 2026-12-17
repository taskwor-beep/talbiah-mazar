import React, { useEffect, useState, useCallback, useRef } from 'react';
import { X, Send, RefreshCw, MessageCircle } from 'lucide-react';
import toast from 'react-hot-toast';
import { supabase } from '../lib/supabase';
import { sendPushNotification } from '../lib/onesignal';

export default function RideChatModal({
  isOpen,
  onClose,
  orderId,
  currentUserId,
  currentUserName,
  currentUserRole,
  otherUserId,
  otherUserName,
}) {
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [tableMissing, setTableMissing] = useState(false);
  const endRef = useRef(null);

  const fetchMessages = useCallback(async () => {
    if (!orderId) return;
    setIsLoading(true);
    try {
      const { data, error } = await supabase
        .from('ride_messages')
        .select('*')
        .eq('order_id', orderId)
        .order('created_at', { ascending: true });

      if (error) {
        if (error.code === '42P01' || error.message?.includes('ride_messages')) {
          setTableMissing(true);
        }
        return;
      }
      setTableMissing(false);
      if (data) {
        setMessages(data);
        setTimeout(() => endRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
      }
    } finally {
      setIsLoading(false);
    }
  }, [orderId]);

  useEffect(() => {
    if (!isOpen || !orderId) return;
    fetchMessages();

    const handlePushOrFocus = () => {
      if (document.visibilityState === 'visible') {
        fetchMessages();
      }
    };
    window.addEventListener('mazar:push-received', fetchMessages);
    window.addEventListener('focus', handlePushOrFocus);

    return () => {
      window.removeEventListener('mazar:push-received', fetchMessages);
      window.removeEventListener('focus', handlePushOrFocus);
    };
  }, [isOpen, orderId, fetchMessages]);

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
        setMessages((prev) => [...prev, data]);
        setTimeout(() => endRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
      }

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
        <div className="bg-gradient-to-r from-orange-500 to-red-500 text-white p-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <MessageCircle size={20} />
            <div>
              <h3 className="font-black text-base">محادثة الرحلة</h3>
              <p className="text-[11px] text-orange-100 font-bold">
                مع {otherUserName || (currentUserRole === 'driver' ? 'المعتمر' : 'السائق')}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={fetchMessages}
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
