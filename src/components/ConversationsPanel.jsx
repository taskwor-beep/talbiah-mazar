import React, { useState, useEffect, useCallback } from 'react';
import { MessageCircle, Search, RefreshCw, Car, MapPin, Phone, Clock } from 'lucide-react';
import { supabase } from '../lib/supabase';

const STATUS_LABELS = {
  pending: { text: 'قيد البحث', cls: 'bg-yellow-100 text-yellow-800' },
  pending_driver_approval: { text: 'طلب مباشر', cls: 'bg-amber-100 text-amber-800' },
  driver_offered: { text: 'عرض سعر', cls: 'bg-orange-100 text-orange-700' },
  accepted: { text: 'رحلة مؤكدة', cls: 'bg-blue-100 text-blue-700' },
  picking_up: { text: 'السائق وصل', cls: 'bg-indigo-100 text-indigo-700' },
  in_transit: { text: 'جارية الآن', cls: 'bg-emerald-100 text-emerald-700' },
  delivered: { text: 'مكتملة', cls: 'bg-green-100 text-green-700' },
  cancelled: { text: 'ملغية', cls: 'bg-red-100 text-red-600' },
};

export default function ConversationsPanel({
  role = 'pilgrim',
  currentUserId,
  currentUserName,
  driverId = null,
  onOpenChat,
  refreshKey = 0,
  onUnreadTotalChange,
}) {
  const [conversations, setConversations] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState('all'); // 'all' | 'with_messages' | 'unread'
  const [tableMissing, setTableMissing] = useState(false);

  const loadConversations = useCallback(async () => {
    const canQuery = role === 'driver' ? !!driverId : !!currentUserId;
    if (!canQuery) {
      setConversations([]);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    try {
      let orders = [];
      if (role === 'driver') {
        const { data, error } = await supabase
          .from('orders')
          .select('id, created_at, pickup_address, dropoff_address, status, total_amount, customer_id, users!orders_customer_id_fkey(full_name, phone_number)')
          .eq('driver_id', driverId)
          .order('created_at', { ascending: false });
        if (!error && data) orders = data;
      } else {
        const { data, error } = await supabase
          .from('orders')
          .select('id, created_at, pickup_address, dropoff_address, status, total_amount, driver_id, drivers(id, user_id, vehicle_type, users(full_name, phone_number))')
          .eq('customer_id', currentUserId)
          .not('driver_id', 'is', null)
          .order('created_at', { ascending: false });
        if (!error && data) orders = data;
      }

      if (!orders.length) {
        setConversations([]);
        if (onUnreadTotalChange) onUnreadTotalChange(0);
        return;
      }

      const orderIds = orders.map((o) => o.id);
      let messagesByOrder = {};

      const { data: msgRows, error: msgErr } = await supabase
        .from('ride_messages')
        .select('id, order_id, sender_id, sender_role, sender_name, message, created_at')
        .in('order_id', orderIds)
        .order('created_at', { ascending: false });

      if (msgErr) {
        if (msgErr.code === '42P01' || msgErr.message?.includes('ride_messages')) {
          setTableMissing(true);
        }
      } else {
        setTableMissing(false);
        (msgRows || []).forEach((m) => {
          if (!messagesByOrder[m.order_id]) {
            messagesByOrder[m.order_id] = [];
          }
          messagesByOrder[m.order_id].push(m);
        });
      }

      let totalUnread = 0;
      const mapped = orders.map((order) => {
        const msgs = messagesByOrder[order.id] || [];
        const lastMessage = msgs.length > 0 ? msgs[0] : null;
        let lastReadAt = 0;
        try {
          const saved = localStorage.getItem(`mazar_chat_last_read_${order.id}`);
          if (saved) lastReadAt = new Date(saved).getTime();
        } catch (_) {}

        const unreadCount = msgs.filter((m) => {
          const isFromOther = m.sender_role !== role;
          const msgTime = m.created_at ? new Date(m.created_at).getTime() : 0;
          return isFromOther && msgTime > lastReadAt;
        }).length;

        totalUnread += unreadCount;

        const partnerName = role === 'driver'
          ? (order.users?.full_name || 'معتمر كريم')
          : (order.drivers?.users?.full_name || 'سائق مزار');

        const partnerPhone = role === 'driver'
          ? (order.users?.phone_number || '')
          : (order.drivers?.users?.phone_number || '');

        const otherUserId = role === 'driver'
          ? order.customer_id
          : order.drivers?.user_id;

        const vehicleType = role === 'pilgrim' ? (order.drivers?.vehicle_type || '') : '';

        return {
          orderId: order.id,
          createdAt: order.created_at,
          pickup: order.pickup_address,
          dropoff: order.dropoff_address,
          status: order.status,
          totalAmount: order.total_amount,
          partnerName,
          partnerPhone,
          otherUserId,
          vehicleType,
          lastMessage,
          messageCount: msgs.length,
          unreadCount,
          sortTime: new Date(lastMessage?.created_at || order.created_at).getTime(),
        };
      });

      mapped.sort((a, b) => b.sortTime - a.sortTime);
      setConversations(mapped);
      if (onUnreadTotalChange) onUnreadTotalChange(totalUnread);
    } finally {
      setIsLoading(false);
    }
  }, [role, currentUserId, driverId, onUnreadTotalChange]);

  useEffect(() => {
    loadConversations();
  }, [loadConversations, refreshKey]);

  const filtered = conversations.filter((c) => {
    if (filterMode === 'with_messages' && c.messageCount === 0) return false;
    if (filterMode === 'unread' && c.unreadCount === 0) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      return (
        (c.partnerName || '').toLowerCase().includes(q) ||
        (c.pickup || '').toLowerCase().includes(q) ||
        (c.dropoff || '').toLowerCase().includes(q) ||
        (c.lastMessage?.message || '').toLowerCase().includes(q)
      );
    }
    return true;
  });

  const formatTime = (iso) => {
    if (!iso) return '';
    try {
      const d = new Date(iso);
      const now = new Date();
      const sameDay = d.toDateString() === now.toDateString();
      return sameDay
        ? d.toLocaleTimeString('ar-DZ', { hour: '2-digit', minute: '2-digit' })
        : d.toLocaleDateString('ar-DZ', { month: 'short', day: 'numeric' });
    } catch {
      return '';
    }
  };

  return (
    <div className="space-y-6 max-w-5xl mx-auto pb-10" dir="rtl">
      {/* Header */}
      <div className="bg-white p-6 rounded-3xl shadow-sm border border-gray-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-black text-gray-800 flex items-center gap-2.5">
            <MessageCircle className="text-orange-500" size={28} />
            {role === 'driver' ? 'محادثاتي مع المعتمرين' : 'محادثاتي مع السائقين'}
          </h2>
          <p className="text-gray-500 text-sm font-bold mt-1">
            {role === 'driver'
              ? 'جميع محادثاتك السابقة والحالية مع المعتمرين في رحلاتك'
              : 'راجع محادثاتك السابقة وتواصل مباشرة مع السائقين في أي رحلة'}
          </p>
        </div>
        <button
          type="button"
          onClick={loadConversations}
          disabled={isLoading}
          className="flex items-center justify-center gap-2 bg-orange-50 hover:bg-orange-100 text-orange-600 font-black px-4 py-2.5 rounded-2xl text-sm transition border border-orange-200 shrink-0"
        >
          <RefreshCw size={16} className={isLoading ? 'animate-spin' : ''} />
          تحديث المحادثات
        </button>
      </div>

      {tableMissing && (
        <div className="bg-amber-50 border border-amber-200 text-amber-800 rounded-2xl p-4 text-xs font-bold text-center">
          جدول المحادثات (`ride_messages`) غير مفعّل بعد في قاعدة البيانات. قم بتشغيل `supabase_upgrade_v2.sql` في Supabase.
        </div>
      )}

      {/* Search & Filter */}
      <div className="bg-white p-4 rounded-3xl shadow-sm border border-gray-100 space-y-3">
        <div className="relative">
          <Search size={18} className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={role === 'driver' ? 'ابحث باسم المعتمر أو الوجهة أو نص الرسالة...' : 'ابحث باسم السائق أو الوجهة أو نص الرسالة...'}
            className="w-full bg-gray-50 border border-gray-200 rounded-2xl py-3 pr-11 pl-4 text-sm font-bold text-gray-800 outline-none focus:border-orange-500 transition"
          />
        </div>
        <div className="flex gap-2 flex-wrap">
          {[
            { id: 'all', label: `الكل (${conversations.length})` },
            { id: 'with_messages', label: `بها رسائل (${conversations.filter((c) => c.messageCount > 0).length})` },
            { id: 'unread', label: `غير مقروءة (${conversations.filter((c) => c.unreadCount > 0).length})` },
          ].map((chip) => (
            <button
              key={chip.id}
              type="button"
              onClick={() => setFilterMode(chip.id)}
              className={`px-4 py-1.5 rounded-xl text-xs font-black transition ${
                filterMode === chip.id
                  ? 'bg-orange-500 text-white shadow-xs'
                  : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
              }`}
            >
              {chip.label}
            </button>
          ))}
        </div>
      </div>

      {/* List */}
      {isLoading ? (
        <div className="bg-white rounded-3xl p-16 text-center shadow-sm border border-gray-100 space-y-3">
          <div className="w-10 h-10 border-4 border-orange-500 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-sm font-bold text-gray-500">جاري تحميل المحادثات...</p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white rounded-3xl p-14 text-center shadow-sm border border-gray-100 border-dashed space-y-3">
          <div className="w-16 h-16 bg-orange-50 text-orange-500 rounded-full flex items-center justify-center mx-auto">
            <MessageCircle size={32} />
          </div>
          <h3 className="text-lg font-black text-gray-800">لا توجد محادثات مطابقة</h3>
          <p className="text-xs font-bold text-gray-500 max-w-md mx-auto">
            {conversations.length === 0
              ? 'ستظهر هنا كل محادثاتك مع السائقين بمجرد قبول أي طلب توصيل أو عرض.'
              : 'جرّب تغيير كلمة البحث أو التصفية لعرض جميع المحادثات.'}
          </p>
        </div>
      ) : (
        <div className="grid gap-4">
          {filtered.map((conv) => {
            const st = STATUS_LABELS[conv.status] || { text: conv.status, cls: 'bg-gray-100 text-gray-600' };
            return (
              <div
                key={conv.orderId}
                className={`bg-white rounded-3xl p-5 shadow-sm border transition hover:shadow-md flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                  conv.unreadCount > 0 ? 'border-orange-300 ring-2 ring-orange-100' : 'border-gray-100'
                }`}
              >
                <div className="flex items-start gap-4 flex-1 min-w-0">
                  <div className="relative shrink-0">
                    <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-orange-500 to-red-500 text-white flex items-center justify-center font-black text-lg shadow-sm">
                      {conv.partnerName ? conv.partnerName[0] : 'م'}
                    </div>
                    {conv.unreadCount > 0 && (
                      <span className="absolute -top-1.5 -right-1.5 min-w-[20px] h-5 px-1 bg-red-600 text-white text-[10px] font-black rounded-full flex items-center justify-center shadow">
                        {conv.unreadCount}
                      </span>
                    )}
                  </div>

                  <div className="flex-1 min-w-0 space-y-1.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="font-black text-base text-gray-900 truncate">
                        {conv.partnerName}
                      </h3>
                      <span className={`text-[10px] font-black px-2.5 py-0.5 rounded-full ${st.cls}`}>
                        {st.text}
                      </span>
                      {conv.vehicleType && (
                        <span className="text-[10px] bg-gray-100 text-gray-600 font-bold px-2 py-0.5 rounded-full flex items-center gap-1">
                          <Car size={11} /> {conv.vehicleType}
                        </span>
                      )}
                    </div>

                    <p className="text-xs text-gray-500 font-bold flex items-center gap-1.5 truncate">
                      <MapPin size={13} className="text-red-500 shrink-0" />
                      <span className="truncate">من {conv.pickup} ← إلى {conv.dropoff}</span>
                    </p>

                    <div className="bg-orange-50/60 border border-orange-100/80 rounded-xl px-3 py-2 flex items-center justify-between gap-2">
                      <p className="text-xs font-bold text-gray-700 truncate">
                        {conv.lastMessage
                          ? `${conv.lastMessage.sender_role === role ? 'أنت: ' : ''}${conv.lastMessage.message}`
                          : 'لا توجد رسائل مسجلة بعد — اضغط لبدء المحادثة'}
                      </p>
                      <span className="text-[10px] text-gray-400 font-bold shrink-0 flex items-center gap-1">
                        <Clock size={11} />
                        {formatTime(conv.lastMessage?.created_at || conv.createdAt)}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      onOpenChat({
                        orderId: conv.orderId,
                        otherUserId: conv.otherUserId,
                        otherUserName: conv.partnerName,
                        tripSummary: `${conv.pickup} ← ${conv.dropoff}`,
                      })
                    }
                    className="flex-1 sm:flex-initial bg-gradient-to-r from-orange-500 to-red-500 hover:from-orange-600 hover:to-red-600 text-white font-black px-5 py-3 rounded-2xl text-xs shadow-sm transition flex items-center justify-center gap-2"
                  >
                    <MessageCircle size={16} />
                    <span>{conv.unreadCount > 0 ? `فتح المحادثة (${conv.unreadCount})` : 'فتح المحادثة'}</span>
                  </button>
                  {conv.partnerPhone && (
                    <a
                      href={`https://wa.me/${conv.partnerPhone.replace(/\D/g, '')}`}
                      target="_blank"
                      rel="noreferrer"
                      className="bg-[#25D366] hover:bg-[#1eb855] text-white p-3 rounded-2xl transition shadow-sm"
                      title="مراسلة عبر واتساب"
                    >
                      <Phone size={16} />
                    </a>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
