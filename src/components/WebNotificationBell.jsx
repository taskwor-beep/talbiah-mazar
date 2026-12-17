import React, { useState, useEffect, useRef } from 'react';
import { Bell, BellRing, Volume2, VolumeX, CheckCheck, MessageCircle, Car, Info, CheckCircle2, AlertTriangle } from 'lucide-react';
import toast from 'react-hot-toast';
import {
  getWebPushStatus,
  requestNotificationPermission,
  showExternalNotification,
  isNativePlatform,
} from '../lib/onesignal';
import {
  isAudioMuted,
  setAudioMuted,
  unlockAudio,
  playBellAlert,
} from '../lib/sound';

export default function WebNotificationBell({
  notifications = [],
  onMarkAllRead,
  onNotificationClick,
  userRole = 'pilgrim',
  identity = null,
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [muted, setMuted] = useState(() => isAudioMuted());
  const [permState, setPermState] = useState(() => getWebPushStatus().permission);
  const [isEnabling, setIsEnabling] = useState(false);
  const containerRef = useRef(null);
  const isNative = isNativePlatform();

  const unreadCount = notifications.filter((n) => !n.read).length;

  useEffect(() => {
    const syncPerm = () => {
      setPermState(getWebPushStatus().permission);
    };
    window.addEventListener('focus', syncPerm);
    document.addEventListener('visibilitychange', syncPerm);
    return () => {
      window.removeEventListener('focus', syncPerm);
      document.removeEventListener('visibilitychange', syncPerm);
    };
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (unreadCount > 0) {
      document.title = `🔔 (${unreadCount}) إشعار جديد - مزار`;
    } else {
      document.title = 'مزار للتوصيل';
    }
  }, [unreadCount]);

  useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('touchstart', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
    };
  }, [isOpen]);

  const handleToggleMute = () => {
    const next = !muted;
    setMuted(next);
    setAudioMuted(next);
    if (!next) {
      unlockAudio();
      playBellAlert();
      toast.success('تم تشغيل صوت الجرس 🔔');
    } else {
      toast('تم كتم صوت الجرس مؤقتاً 🔕');
    }
  };

  const handleEnableWebPush = async () => {
    setIsEnabling(true);
    try {
      unlockAudio();
      const granted = await requestNotificationPermission(identity);
      const latestPerm = getWebPushStatus().permission;
      setPermState(latestPerm);

      if (granted || latestPerm === 'granted') {
        playBellAlert();
        await showExternalNotification({
          title: userRole === 'driver' ? '🔔 تم تفعيل تنبيهات السائق!' : '🔔 تم تفعيل تنبيهات مزار!',
          message: userRole === 'driver'
            ? 'ستصلك تنبيهات الطلبات والرسائل فوراً بالصوت وإشعارات المتصفح.'
            : 'ستصلك تنبيهات عروض السائقين والرسائل فوراً بالصوت وإشعارات المتصفح.',
          url: '/',
        });
        toast.success('تم تفعيل تنبيهات المتصفح والجرس بنجاح! 🔔');
      } else if (latestPerm === 'denied') {
        toast.error('تم حظر الإشعارات من المتصفح. يرجى السماح بها من أيقونة القفل بجانب رابط الموقع.');
      } else {
        toast('يرجى الموافقة على إذن الإشعارات في نافذة المتصفح 🔔');
      }
    } finally {
      setIsEnabling(false);
    }
  };

  const handleTestBell = async () => {
    unlockAudio();
    if (muted) {
      setMuted(false);
      setAudioMuted(false);
    }
    playBellAlert();
    await showExternalNotification({
      title: userRole === 'driver' ? '🔔 تجربة جرس السائق - مزار' : '🔔 تجربة جرس المعتمر - مزار',
      message: 'صوت الجرس وتنبيهات المتصفح تعمل بنجاح!',
      url: '/',
    });
    toast.success('تم رنّ الجرس بنجاح! 🔔');
  };

  const getNotifIcon = (type) => {
    if (type === 'chat') return <MessageCircle size={16} className="text-blue-600" />;
    if (type === 'order' || type === 'ride') return <Car size={16} className="text-orange-600" />;
    return <Info size={16} className="text-emerald-600" />;
  };

  const formatTime = (iso) => {
    if (!iso) return '';
    try {
      return new Date(iso).toLocaleTimeString('ar-DZ', { hour: '2-digit', minute: '2-digit' });
    } catch {
      return '';
    }
  };

  return (
    <div className="relative" ref={containerRef} dir="rtl">
      <button
        type="button"
        onClick={() => {
          unlockAudio();
          setIsOpen((prev) => !prev);
        }}
        className={`relative p-2.5 rounded-2xl border transition flex items-center justify-center shadow-xs ${
          unreadCount > 0
            ? 'bg-orange-50 border-orange-300 text-orange-600 hover:bg-orange-100'
            : 'bg-white border-gray-200 text-gray-700 hover:bg-gray-50'
        }`}
        title="التنبيهات والجرس"
        aria-label="التنبيهات والجرس"
      >
        {unreadCount > 0 ? <BellRing size={20} className="animate-bounce" /> : <Bell size={20} />}

        {unreadCount > 0 && (
          <span className="absolute -top-1.5 -right-1.5 min-w-[20px] h-5 px-1 bg-red-600 text-white text-[10px] font-black rounded-full flex items-center justify-center shadow-sm animate-pulse">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}

        {!isNative && (
          <span
            className={`absolute -bottom-0.5 -left-0.5 w-2.5 h-2.5 rounded-full border-2 border-white ${
              permState === 'granted' ? 'bg-emerald-500' : 'bg-amber-400'
            }`}
          />
        )}
      </button>

      {isOpen && (
        <div className="fixed sm:absolute left-3 right-3 sm:left-0 sm:right-auto top-16 sm:top-full sm:mt-2 sm:w-96 bg-white rounded-3xl shadow-2xl border border-orange-100 z-[160] overflow-hidden">
          {/* Header */}
          <div className="bg-gradient-to-r from-orange-500 to-red-500 text-white px-4 py-3.5 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <BellRing size={18} />
              <span className="font-black text-sm">التنبيهات والجرس</span>
              {unreadCount > 0 && (
                <span className="bg-white/20 text-white text-[10px] font-black px-2 py-0.5 rounded-full">
                  {unreadCount} جديد
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleToggleMute}
                className="p-1.5 rounded-xl bg-white/15 hover:bg-white/25 transition text-xs font-bold flex items-center gap-1"
                title={muted ? 'تشغيل صوت الجرس' : 'كتم صوت الجرس'}
              >
                {muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
              </button>
              {unreadCount > 0 && onMarkAllRead && (
                <button
                  type="button"
                  onClick={onMarkAllRead}
                  className="px-2.5 py-1 rounded-xl bg-white/15 hover:bg-white/25 transition text-[11px] font-black flex items-center gap-1"
                >
                  <CheckCheck size={14} /> قراءة الكل
                </button>
              )}
            </div>
          </div>

          {/* Web Push Permission / Test Bar */}
          {!isNative && (
            <div className="p-3 bg-orange-50/70 border-b border-orange-100 space-y-2">
              {permState === 'granted' ? (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-black text-emerald-700 flex items-center gap-1">
                    <CheckCircle2 size={14} className="text-emerald-600" />
                    تنبيهات المتصفح مفعّلة
                  </span>
                  <button
                    type="button"
                    onClick={handleTestBell}
                    className="bg-white hover:bg-orange-100 text-orange-600 border border-orange-200 px-2.5 py-1 rounded-xl text-[11px] font-black transition shadow-2xs"
                  >
                    🔔 تجربة الجرس والإشعار
                  </button>
                </div>
              ) : (
                <div className="space-y-1.5">
                  <button
                    type="button"
                    onClick={handleEnableWebPush}
                    disabled={isEnabling}
                    className="w-full bg-gradient-to-r from-orange-500 to-red-500 hover:from-orange-600 hover:to-red-600 text-white font-black py-2 px-3 rounded-xl text-xs shadow-sm transition flex items-center justify-center gap-1.5 disabled:opacity-60"
                  >
                    <BellRing size={15} />
                    {isEnabling ? 'جاري التفعيل...' : '🔔 تفعيل تنبيهات المتصفح والجرس'}
                  </button>
                  {permState === 'denied' && (
                    <p className="text-[10px] text-rose-600 font-bold flex items-center gap-1">
                      <AlertTriangle size={12} className="shrink-0" />
                      التنبيهات محظورة حالياً في المتصفح: اسمح بالإشعارات من أيقونة القفل بجانب العنوان.
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Notifications List */}
          <div className="max-h-80 overflow-y-auto divide-y divide-gray-100">
            {notifications.length === 0 ? (
              <div className="py-10 px-4 text-center text-gray-400">
                <Bell size={28} className="mx-auto mb-2 opacity-30" />
                <p className="text-xs font-bold">لا توجد تنبيهات بعد</p>
                <p className="text-[10px] mt-1">ستظهر هنا إشعارات الطلبات والرسائل مع رنّة الجرس</p>
              </div>
            ) : (
              notifications.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    if (onNotificationClick) onNotificationClick(item);
                    setIsOpen(false);
                  }}
                  className={`w-full text-right p-3.5 hover:bg-orange-50/50 transition flex items-start gap-3 ${
                    !item.read ? 'bg-orange-50/40' : 'bg-white'
                  }`}
                >
                  <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                    item.type === 'chat'
                      ? 'bg-blue-50'
                      : item.type === 'order' || item.type === 'ride'
                      ? 'bg-orange-100'
                      : 'bg-emerald-50'
                  }`}>
                    {getNotifIcon(item.type)}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-black text-xs text-gray-900 truncate">{item.title}</p>
                      <span className="text-[10px] text-gray-400 font-bold shrink-0">
                        {formatTime(item.createdAt)}
                      </span>
                    </div>
                    <p className="text-[11px] text-gray-600 font-bold mt-0.5 line-clamp-2 leading-relaxed">
                      {item.message}
                    </p>
                  </div>
                  {!item.read && (
                    <span className="w-2 h-2 rounded-full bg-orange-500 mt-2 shrink-0" />
                  )}
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
