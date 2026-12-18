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

function getPartnerLastReadMs(partnerKey, orderIds) {
  let maxTs = 0;
  try {
    if (partnerKey) {
      const pSaved = localStorage.getItem(`mazar_chat_last_read_partner_${partnerKey}`);
      if (pSaved) {
        const t = new Date(pSaved).getTime();
        if (!Number.isNaN(t)) maxTs = Math.max(maxTs, t);
      }
    }
    (orderIds || []).forEach((oid) => {
      const oSaved = localStorage.getItem(`mazar_chat_last_read_${oid}`);
      if (oSaved) {
        const t = new Date(oSaved).getTime();
        if (!Number.isNaN(t)) maxTs = Math.max(maxTs, t);
      }
    });
  } catch (_) {}
  return maxTs;
}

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
      const messagesByOrder = {};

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

      // Group all trips & messages into ONE unified conversation per partner person
      const groupsMap = new Map();

      orders.forEach((order) => {
        const partnerKey = role === 'driver'
          ? String(order.customer_id || order.id)
          : String(order.drivers?.user_id || order.driver_id || order.id);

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

        if (!groupsMap.has(partnerKey)) {
          groupsMap.set(partnerKey, {
            partnerKey,
            latestOrderId: order.id,
            orderIds: [order.id],
            createdAt: order.created_at,
            pickup: order.pickup_address,
            dropoff: order.dropoff_address,
            status: order.status,
            totalAmount: order.total_amount,
            partnerName,
            partnerPhone,
            otherUserId,
            vehicleType,
          });
        } else {
          const existing = groupsMap.get(partnerKey);
          existing.orderIds.push(order.id);
          if (!existing.partnerPhone && partnerPhone) existing.partnerPhone = partnerPhone;
          if (!existing.otherUserId && otherUserId) existing.otherUserId = otherUserId;
          if (!existing.vehicleType && vehicleType) existing.vehicleType = vehicleType;
        }
      });

      let totalUnread = 0;
      const unified = Array.from(groupsMap.values()).map((group) => {
        const allMsgs = [];
        group.orderIds.forEach((oid) => {
          const list = messagesByOrder[oid];
          if (list && list.length > 0) {
            allMsgs.push(...list);
          }
        });

        allMsgs.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

        const lastMessage = allMsgs.length > 0 ? allMsgs[0] : null;
        const lastReadAt = getPartnerLastReadMs(group.partnerKey, group.orderIds);

        const unreadCount = allMsgs.filter((m) => {
          const isFromOther = m.sender_role !== role;
          const msgTime = m.created_at ? new Date(m.created_at).getTime() : 0;
          return isFromOther && msgTime > lastReadAt;
        }).length;

        totalUnread += unreadCount;

        return {
          ...group,
          tripCount: group.orderIds.length,
          lastMessage,
          messageCount: allMsgs.length,
          unreadCount,
          sortTime: new Date(lastMessage?.created_at || group.createdAt).getTime(),
        };
      });

      unified.sort((a, b) => b.sortTime - a.sortTime);
      setConversations(unified);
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
    <div className="w-full max-w-5xl mx-auto space-y-5 pb-10 min-w-0 overflow-x-hidden" dir="rtl">
      {/* Header */}
      <div className="bg-white p-4 sm:p-6 rounded-3xl shadow-sm border border-gray-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4 w-full min-w-0">
        <div className="min-w-0">
          <h2 className="text-xl sm:text-2xl font-black text-gray-800 flex items-center gap-2.5">
            <MessageCircle className="text-orange-500 shrink-0" size={26} />
            <span className="truncate">{role === 'driver' ? 'محادثاتي مع المعتمرين' : 'محادثاتي مع السائقين'}</span>
          </h2>
          <p className="text-gray-500 text-xs sm:text-sm font-bold mt-1">
            {role === 'driver'
              ? 'محادثة موحدة لكل معتمر تجمع جميع رسائلكم عبر كل الرحلات'
              : 'محادثة موحدة لكل سائق تجمع جميع رسائلكم السابقة والحالية'}
          </p>
        </div>
        <button
          type="button"
          onClick={loadConversations}
          disabled={isLoading}
          className="flex items-center justify-center gap-2 bg-orange-50 hover:bg-orange-100 text-orange-600 font-black px-4 py-2.5 rounded-2xl text-sm transition border border-orange-200 shrink-0 w-full sm:w-auto"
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
      <div className="bg-white p-4 rounded-3xl shadow-sm border border-gray-100 space-y-3 w-full min-w-0">
        <div className="relative w-full">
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
              className={`px-3.5 py-1.5 rounded-xl text-xs font-black transition ${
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
        <div className="bg-white rounded-3xl p-12 sm:p-16 text-center shadow-sm border border-gray-100 space-y-3 w-full">
          <div className="w-10 h-10 border-4 border-orange-500 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-sm font-bold text-gray-500">جاري تحميل المحادثات...</p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white rounded-3xl p-10 sm:p-14 text-center shadow-sm border border-gray-100 border-dashed space-y-3 w-full">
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
        <div className="flex flex-col gap-3.5 w-full min-w-0">
          {filtered.map((conv) => {
            const st = STATUS_LABELS[conv.status] || { text: conv.status, cls: 'bg-gray-100 text-gray-600' };
            return (
              <div
                key={conv.partnerKey}
                className={`w-full min-w-0 max-w-full overflow-hidden bg-white rounded-3xl p-4 sm:p-5 shadow-sm border transition hover:shadow-md flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 ${
                  conv.unreadCount > 0 ? 'border-orange-300 ring-2 ring-orange-100' : 'border-gray-100'
                }`}
              >
                <div className="flex items-start gap-3 flex-1 min-w-0 w-full overflow-hidden">
                  <div className="relative shrink-0">
                    <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-2xl bg-gradient-to-br from-orange-500 to-red-500 text-white flex items-center justify-center font-black text-lg shadow-sm">
                      {conv.partnerName ? conv.partnerName[0] : 'م'}
                    </div>
                    {conv.unreadCount > 0 && (
                      <span className="absolute -top-1.5 -right-1.5 min-w-[20px] h-5 px-1 bg-red-600 text-white text-[10px] font-black rounded-full flex items-center justify-center shadow">
                        {conv.unreadCount}
                      </span>
                    )}
                  </div>

                  <div className="flex-1 min-w-0 overflow-hidden space-y-1.5">
                    <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
                      <h3 className="font-black text-sm sm:text-base text-gray-900 truncate max-w-full">
                        {conv.partnerName}
                      </h3>
                      <span className={`text-[10px] font-black px-2 py-0.5 rounded-full shrink-0 ${st.cls}`}>
                        {st.text}
                      </span>
                      {conv.tripCount > 1 && (
                        <span className="text-[10px] bg-orange-100 text-orange-700 font-black px-2 py-0.5 rounded-full shrink-0">
                          {conv.tripCount} رحلات
                        </span>
                      )}
                      {conv.vehicleType && (
                        <span className="text-[10px] bg-gray-100 text-gray-600 font-bold px-2 py-0.5 rounded-full inline-flex items-center gap-1 shrink-0 max-w-full truncate">
                          <Car size={11} className="shrink-0" /> {conv.vehicleType}
                        </span>
                      )}
                    </div>

                    <p className="text-xs text-gray-500 font-bold flex items-center gap-1.5 min-w-0 w-full">
                      <MapPin size={13} className="text-red-500 shrink-0" />
                      <span className="truncate flex-1 min-w-0">من {conv.pickup} ← إلى {conv.dropoff}</span>
                    </p>

                    <div className="w-full min-w-0 overflow-hidden bg-orange-50/60 border border-orange-100/80 rounded-xl px-3 py-2 flex items-center justify-between gap-2">
                      <p className="text-xs font-bold text-gray-700 truncate flex-1 min-w-0">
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

                <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto">
                  <button
                    type="button"
                    onClick={() =>
                      onOpenChat({
                        orderId: conv.latestOrderId,
                        orderIds: conv.orderIds,
                        partnerKey: conv.partnerKey,
                        otherUserId: conv.otherUserId,
                        otherUserName: conv.partnerName,
                        tripSummary:
                          conv.tripCount > 1
                            ? `آخر رحلة: ${conv.pickup} ← ${conv.dropoff} (${conv.tripCount} رحلات)`
                            : `${conv.pickup} ← ${conv.dropoff}`,
                      })
                    }
                    className="flex-1 sm:flex-initial bg-gradient-to-r from-orange-500 to-red-500 hover:from-orange-600 hover:to-red-600 text-white font-black px-4 sm:px-5 py-3 rounded-2xl text-xs shadow-sm transition flex items-center justify-center gap-2 min-w-0"
                  >
                    <MessageCircle size={16} className="shrink-0" />
                    <span className="truncate">{conv.unreadCount > 0 ? `فتح المحادثة (${conv.unreadCount})` : 'فتح المحادثة'}</span>
                  </button>
                  {conv.partnerPhone && (
                    <a
                      href={`https://wa.me/${conv.partnerPhone.replace(/\D/g, '')}`}
                      target="_blank"
                      rel="noreferrer"
                      className="bg-[#25D366] hover:bg-[#1eb855] text-white p-3 rounded-2xl transition shadow-sm shrink-0"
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
