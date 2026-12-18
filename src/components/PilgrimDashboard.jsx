import React, { useState, useEffect } from 'react';
import { 
  MapPin, Navigation, Clock, CreditCard, User, LogOut, CheckCircle2, 
  Navigation2, Home, Search as SearchIcon, Settings, Wallet, Download, 
  Bell, ChevronDown, Check, Building, ShieldCheck, AlertCircle, Calendar, 
  RefreshCw, Phone, MessageCircle, Car, Info, Sparkles, CheckCircle, ArrowRight, ExternalLink,
  Pencil, Save, X, Mail, Star, FileText, Trash2
} from 'lucide-react';
import toast from 'react-hot-toast';
import { supabase, SUPABASE_URL } from '../lib/supabase';
import Footer from './Footer';
import RideMap from './RideMap';
import RideChatModal from './RideChatModal';
import WebNotificationBell from './WebNotificationBell';
import ConversationsPanel from './ConversationsPanel';
import { playNewOrderAlert, playSuccessChime, playCancelChime, playBellAlert, playChatBell, unlockAudio } from '../lib/sound';
import { loginOneSignalUser, isNativePlatform, getWebPushStatus, requestNotificationPermission, sendPushNotification, showExternalNotification, notifyLocalTabs } from '../lib/onesignal';
import { DESTINATIONS_DB } from '../lib/destinations';
import { getReliablePosition } from '../lib/geo';
import { parseSarToDzd, dzdToSar } from '../lib/currency';
import { downloadTripReceiptPdf } from '../lib/receipt';

export default function PilgrimDashboard({ userName: initialUserName, userId: propUserId, onLogout, onGoHome, onUpdateUserName }) {
  const [userName, setUserName] = useState(initialUserName || '');
  const [userPhone, setUserPhone] = useState('');
  const [userEmail, setUserEmail] = useState('');
  const [userId, setUserId] = useState(propUserId || localStorage.getItem('userId') || null);
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [editForm, setEditForm] = useState({
    full_name: initialUserName || '',
    phone_number: '',
    email: '',
    hotel: 'فندق أبراج الكسوة'
  });

  const [activeTab, setActiveTab] = useState('book'); // 'book', 'history', 'payment', 'settings'
  const [rideStatus, setRideStatus] = useState('idle'); // idle, requesting, active
  const [selectedPackage, setSelectedPackage] = useState(null);
  const [pickup, setPickup] = useState('فندق أبراج الكسوة');
  const [dropoff, setDropoff] = useState('');
  const [dropoffCoords, setDropoffCoords] = useState(null);
  const [isSelectingDropoff, setIsSelectingDropoff] = useState(false);
  const [destCityTab, setDestCityTab] = useState('makkah');
  const [destCategory, setDestCategory] = useState('all');
  const [destSearchQuery, setDestSearchQuery] = useState('');
  const [locationCoords, setLocationCoords] = useState(null);
  const [currentOrderId, setCurrentOrderId] = useState(null);
  const [offeredRide, setOfferedRide] = useState(null);
  const [currentOrderType, setCurrentOrderType] = useState('search');
  const [driverLiveCoords, setDriverLiveCoords] = useState(null);

  const [availablePackages, setAvailablePackages] = useState([]);
  const [availableOffers, setAvailableOffers] = useState([]);
  const [pastTrips, setPastTrips] = useState([]);
  const [isLoadingTrips, setIsLoadingTrips] = useState(false);
  const [pendingPayment, setPendingPayment] = useState(() => {
    try {
      const cid = localStorage.getItem('mazar_chargily_checkout_id');
      const oid = localStorage.getItem('mazar_pending_chargily_order_id');
      const curl = localStorage.getItem('mazar_chargily_checkout_url');
      return (cid && oid) ? { checkoutId: cid, orderId: oid, checkoutUrl: curl } : null;
    } catch {
      return null;
    }
  });
  const [isVerifyingPayment, setIsVerifyingPayment] = useState(false);
  const [sarToDzdRate, setSarToDzdRate] = useState(65);
  const [chatTarget, setChatTarget] = useState(null); // { orderId, otherUserId, otherUserName, tripSummary }
  const [unreadChatsCount, setUnreadChatsCount] = useState(0);
  const [chatRefreshKey, setChatRefreshKey] = useState(0);
  const [webPushPerm, setWebPushPerm] = useState(() => getWebPushStatus().permission);
  const [webNotifications, setWebNotifications] = useState(() => {
    try {
      const uid = propUserId || localStorage.getItem('userId') || 'guest';
      const raw = localStorage.getItem(`mazar_notifs_pilgrim_${uid}`);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });
  const [ratingModal, setRatingModal] = useState(null); // { orderId, driverId, driverName }
  const [ratingValue, setRatingValue] = useState(5);
  const [ratingComment, setRatingComment] = useState('');
  const [isSubmittingRating, setIsSubmittingRating] = useState(false);
  const isConfirmingPaymentRef = React.useRef(false);
  const lastOrderStatusRef = React.useRef(null);
  const knownChatMsgIdsRef = React.useRef(new Set());
  const hasInitChatPollRef = React.useRef(false);
  const pilgrimOrderIdsRef = React.useRef([]);
  const lastBellRingRef = React.useRef(0);
  const chatTargetRef = React.useRef(null);

  useEffect(() => {
    chatTargetRef.current = chatTarget;
  }, [chatTarget]);

  const ringBellSafe = React.useCallback((kind = 'bell') => {
    const now = Date.now();
    if (now - lastBellRingRef.current < 1800) return;
    lastBellRingRef.current = now;
    if (kind === 'chat') {
      playChatBell();
    } else if (kind === 'cancel') {
      playCancelChime();
    } else {
      playBellAlert();
    }
  }, []);

  const pushWebNotification = React.useCallback(({ title, message, type = 'order', orderId = null }) => {
    const entry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      title,
      message,
      type,
      orderId,
      read: false,
      createdAt: new Date().toISOString(),
    };
    setWebNotifications((prev) => {
      const next = [entry, ...prev].slice(0, 25);
      try {
        const uid = propUserId || userId || localStorage.getItem('userId') || 'guest';
        localStorage.setItem(`mazar_notifs_pilgrim_${uid}`, JSON.stringify(next));
      } catch (_) {}
      return next;
    });
  }, [propUserId, userId]);

  const markAllWebNotificationsRead = React.useCallback(() => {
    setWebNotifications((prev) => {
      const next = prev.map((n) => ({ ...n, read: true }));
      try {
        const uid = propUserId || userId || localStorage.getItem('userId') || 'guest';
        localStorage.setItem(`mazar_notifs_pilgrim_${uid}`, JSON.stringify(next));
      } catch (_) {}
      return next;
    });
  }, [propUserId, userId]);

  useEffect(() => {
    try {
      const draftPickup = sessionStorage.getItem('mazar_draft_pickup');
      const draftDropoff = sessionStorage.getItem('mazar_draft_dropoff');
      if (draftPickup) {
        setPickup(draftPickup);
        sessionStorage.removeItem('mazar_draft_pickup');
      }
      if (draftDropoff) {
        setDropoff(draftDropoff);
        sessionStorage.removeItem('mazar_draft_dropoff');
      }
    } catch (_) {}
  }, []);

  useEffect(() => {
    if (initialUserName && initialUserName !== userName) {
      setUserName(initialUserName);
      setEditForm(prev => ({ ...prev, full_name: initialUserName }));
    }
  }, [initialUserName]);

  useEffect(() => {
    const currentUserId = propUserId || userId || localStorage.getItem('userId');
    loginOneSignalUser(currentUserId, 'pilgrim', userName);
    requestNotificationPermission();
    fetchUserProfile();

    // Check if returning from Chargily checkout
    const urlParams = new URLSearchParams(window.location.search);
    const pStatus = urlParams.get('payment_status');
    const orderIdParam = urlParams.get('order_id') || localStorage.getItem('mazar_pending_chargily_order_id') || localStorage.getItem('mazar_active_order_id');
    const storedCheckoutId = localStorage.getItem('mazar_chargily_checkout_id');

    if (pStatus === 'success' && orderIdParam) {
      window.history.replaceState({}, document.title, window.location.pathname);
      (async () => {
        if (storedCheckoutId) {
          await verifyAndConfirmPayment(storedCheckoutId, orderIdParam, true);
        } else {
          // Verify directly from DB (updated by chargily-webhook)
          const { data: orderRow } = await supabase
            .from('orders')
            .select('*, drivers(user_id, users(full_name, phone_number))')
            .eq('id', orderIdParam)
            .maybeSingle();
          if (orderRow?.payment_status === 'paid') {
            setCurrentOrderId(orderRow.id);
            setOfferedRide(orderRow);
            setRideStatus('active');
            lastOrderStatusRef.current = orderRow.status;
            localStorage.setItem('mazar_active_order_id', orderRow.id);
            localStorage.removeItem('mazar_pending_chargily_order_id');
            setPendingPayment(null);
            toast.success('تم تأكيد الدفع بنجاح عبر Chargily! السائق في طريقه إليك 🚗💳', { duration: 7000 });
          } else {
            toast('جاري التحقق من حالة الدفع من بوابة شارجيلي...', { icon: '⏳' });
          }
        }
        fetchData(orderIdParam);
        fetchPastTrips();
      })();
    } else if (pStatus === 'failed') {
      toast.error('لم تكتمل عملية الدفع الإلكتروني. يمكنك المحاولة مجدداً أو اختيار الدفع نقداً.');
      window.history.replaceState({}, document.title, window.location.pathname);
      fetchData();
      fetchPastTrips();
    } else {
      fetchData();
      fetchPastTrips();
    }
  }, []);

  const fetchUserProfile = async () => {
    try {
      const targetUserId = propUserId || userId || localStorage.getItem('userId');
      let userData = null;

      if (targetUserId) {
        const { data } = await supabase.from('users').select('*').eq('id', targetUserId).maybeSingle();
        userData = data;
      } else {
        const searchName = userName || initialUserName;
        if (!searchName) return;
        const { data } = await supabase.from('users').select('*').eq('full_name', searchName).limit(1).maybeSingle();
        userData = data;
      }

      if (userData) {
        setUserId(userData.id);
        setUserName(userData.full_name);
        setUserPhone(userData.phone_number || '');
        setUserEmail(userData.email || '');
        setEditForm({
          full_name: userData.full_name || '',
          phone_number: userData.phone_number || '',
          email: userData.email || '',
          hotel: pickup || 'فندق أبراج الكسوة'
        });
      }
    } catch (err) {
      console.error('Failed to fetch user profile:', err);
    }
  };

  const handleSaveProfile = async (e) => {
    if (e) e.preventDefault();
    if (!editForm.full_name.trim()) {
      return toast.error('يرجى إدخال الاسم الكامل');
    }

    setIsSavingProfile(true);
    const toastId = toast.loading('جاري حفظ بيانات الملف الشخصي...');

    try {
      const trimmedName = editForm.full_name.trim();
      const trimmedPhone = editForm.phone_number.trim();
      const trimmedEmail = editForm.email.trim();
      const trimmedHotel = editForm.hotel.trim();

      let targetId = userId;

      if (!targetId) {
        const { data: existingUser } = await supabase
          .from('users')
          .select('id')
          .eq('full_name', userName)
          .limit(1)
          .maybeSingle();

        if (existingUser) {
          targetId = existingUser.id;
        }
      }

      if (targetId) {
        const { error } = await supabase
          .from('users')
          .update({
            full_name: trimmedName,
            phone_number: trimmedPhone || null,
            email: trimmedEmail || null
          })
          .eq('id', targetId);

        if (error) throw error;
      } else {
        const { data: newUser, error } = await supabase
          .from('users')
          .insert([{
            full_name: trimmedName,
            phone_number: trimmedPhone || '0500000000',
            email: trimmedEmail || null,
            role: 'pilgrim'
          }])
          .select()
          .single();

        if (error) throw error;
        if (newUser) {
          targetId = newUser.id;
          setUserId(newUser.id);
        }
      }

      setUserName(trimmedName);
      setUserPhone(trimmedPhone);
      setUserEmail(trimmedEmail);
      if (trimmedHotel) {
        setPickup(trimmedHotel);
      }

      localStorage.setItem('userName', trimmedName);
      if (onUpdateUserName) {
        onUpdateUserName(trimmedName);
      }

      setIsEditingProfile(false);
      toast.success('تم تحديث ملفك الشخصي بنجاح! ✨', { id: toastId });
      fetchPastTrips();
    } catch (err) {
      console.error('Failed to update profile:', err);
      toast.error('حدث خطأ أثناء حفظ الملف الشخصي: ' + err.message, { id: toastId });
    } finally {
      setIsSavingProfile(false);
    }
  };

  const getDeletedOrderIds = (uid) => {
    try {
      const raw = localStorage.getItem(`mazar_deleted_orders_${uid || 'guest'}`);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  };

  const addDeletedOrderIds = (uid, ids) => {
    try {
      const current = new Set(getDeletedOrderIds(uid));
      (ids || []).forEach((id) => {
        if (id) current.add(id);
      });
      localStorage.setItem(`mazar_deleted_orders_${uid || 'guest'}`, JSON.stringify(Array.from(current)));
    } catch (_) {}
  };

  const fetchPastTrips = async () => {
    setIsLoadingTrips(true);
    try {
      const targetUserId = propUserId || userId || localStorage.getItem('userId');
      let resolvedCustomerId = targetUserId;
      if (!resolvedCustomerId && userName) {
        const { data: userData } = await supabase.from('users').select('id').eq('full_name', userName).limit(1).maybeSingle();
        resolvedCustomerId = userData?.id;
      }
      if (!resolvedCustomerId) {
        setIsLoadingTrips(false);
        return;
      }
      const { data, error } = await supabase
        .from('orders')
        .select(`
          id,
          created_at,
          pickup_address,
          dropoff_address,
          status,
          total_amount,
          payment_method,
          payment_status,
          driver_id,
          drivers (
            id,
            user_id,
            users (
              full_name,
              phone_number
            )
          )
        `)
        .eq('customer_id', resolvedCustomerId)
        .order('created_at', { ascending: false });

      if (data && !error) {
        const deletedSet = new Set(getDeletedOrderIds(resolvedCustomerId));
        const visibleTrips = data.filter((o) => !deletedSet.has(o.id));
        setPastTrips(visibleTrips);
        pilgrimOrderIdsRef.current = data.map((o) => o.id);
      }
    } catch (err) {
      console.error('Failed to load past trips:', err);
    } finally {
      setIsLoadingTrips(false);
    }
  };

  const handleDeletePastTrip = async (trip) => {
    if (!trip?.id) return;
    if (['accepted', 'picking_up', 'in_transit'].includes(trip.status)) {
      return toast.error('لا يمكن حذف رحلة جارية حالياً، يمكنك إنهاؤها أو إلغاؤها أولاً.');
    }
    if (!window.confirm('هل أنت متأكد من حذف هذا العرض/الرحلة من سجلك؟')) return;

    const resolvedCustomerId = propUserId || userId || localStorage.getItem('userId');
    try {
      let deletedInDb = false;
      if (resolvedCustomerId) {
        const { data: delRows, error: delErr } = await supabase
          .from('orders')
          .delete()
          .eq('id', trip.id)
          .eq('customer_id', resolvedCustomerId)
          .select('id');
        if (!delErr && Array.isArray(delRows) && delRows.length > 0) {
          deletedInDb = true;
        }
      }

      if (!deletedInDb && ['pending', 'pending_driver_approval', 'driver_offered'].includes(trip.status)) {
        await supabase.from('orders').update({ status: 'cancelled' }).eq('id', trip.id);
      }

      if (trip.driver_id && ['pending_driver_approval', 'driver_offered'].includes(trip.status)) {
        const dUserId = trip.drivers?.user_id || null;
        sendPushNotification({
          title: '⚠️ قام المعتمر بإلغاء المشوار',
          message: `قام المعتمر ${userName || ''} بإلغاء الطلب (${trip.pickup_address} ← ${trip.dropoff_address}).`,
          targetDriverId: trip.driver_id,
          targetUserId: dUserId,
          targetUrl: '/',
          data: { orderId: trip.id, type: 'order_cancelled', urgent: true }
        }).catch(() => {});
      }

      if (trip.id === currentOrderId) {
        lastOrderStatusRef.current = null;
        setRideStatus('idle');
        setOfferedRide(null);
        setCurrentOrderId(null);
        setDriverLiveCoords(null);
        setPendingPayment(null);
        localStorage.removeItem('mazar_active_order_id');
        localStorage.removeItem('mazar_pending_chargily_order_id');
        localStorage.removeItem('mazar_chargily_checkout_id');
        localStorage.removeItem('mazar_chargily_checkout_url');
      }

      addDeletedOrderIds(resolvedCustomerId, [trip.id]);
      setPastTrips((prev) => prev.filter((t) => t.id !== trip.id));
      notifyLocalTabs('order-updated', { orderId: trip.id });
      toast.success('تم حذف العرض من سجلك بنجاح 🗑️');
    } catch (err) {
      toast.error('تعذر حذف العرض: ' + (err.message || 'خطأ غير متوقع'));
    }
  };

  const handleClearPastTrips = async () => {
    const deletable = pastTrips.filter((t) => !['accepted', 'picking_up', 'in_transit'].includes(t.status));
    if (deletable.length === 0) {
      return toast('لا توجد عروض أو رحلات منتهية قابلة للحذف حالياً');
    }
    if (!window.confirm(`هل تريد حذف جميع العروض والرحلات السابقة (${deletable.length}) من سجلك؟`)) return;

    const resolvedCustomerId = propUserId || userId || localStorage.getItem('userId');
    const deletableIds = deletable.map((t) => t.id);
    try {
      let deletedInDb = false;
      if (resolvedCustomerId) {
        const { data: delRows, error: delErr } = await supabase
          .from('orders')
          .delete()
          .in('id', deletableIds)
          .eq('customer_id', resolvedCustomerId)
          .select('id');
        if (!delErr && Array.isArray(delRows) && delRows.length > 0) {
          deletedInDb = true;
        }
      }

      if (!deletedInDb) {
        const openTrips = deletable.filter((t) => ['pending', 'pending_driver_approval', 'driver_offered'].includes(t.status));
        const openIds = openTrips.map((t) => t.id);
        if (openIds.length > 0) {
          await supabase.from('orders').update({ status: 'cancelled' }).in('id', openIds);
          openTrips.forEach((t) => {
            if (t.driver_id) {
              sendPushNotification({
                title: '⚠️ قام المعتمر بإلغاء المشوار',
                message: `قام المعتمر ${userName || ''} بإلغاء الطلب (${t.pickup_address} ← ${t.dropoff_address}).`,
                targetDriverId: t.driver_id,
                targetUserId: t.drivers?.user_id || null,
                targetUrl: '/',
                data: { orderId: t.id, type: 'order_cancelled', urgent: true }
              }).catch(() => {});
            }
          });
        }
      }

      if (currentOrderId && deletableIds.includes(currentOrderId)) {
        lastOrderStatusRef.current = null;
        setRideStatus('idle');
        setOfferedRide(null);
        setCurrentOrderId(null);
        setDriverLiveCoords(null);
        setPendingPayment(null);
        localStorage.removeItem('mazar_active_order_id');
        localStorage.removeItem('mazar_pending_chargily_order_id');
        localStorage.removeItem('mazar_chargily_checkout_id');
        localStorage.removeItem('mazar_chargily_checkout_url');
      }

      addDeletedOrderIds(resolvedCustomerId, deletableIds);
      setPastTrips((prev) => prev.filter((t) => !deletableIds.includes(t.id)));
      notifyLocalTabs('order-updated', {});
      toast.success(`تم حذف ${deletable.length} عرض/رحلة من السجل بنجاح 🗑️`);
    } catch (err) {
      toast.error('تعذر حذف السجل: ' + (err.message || 'خطأ غير متوقع'));
    }
  };

  const verifyAndConfirmPayment = async (checkoutId, orderId, isManual = false) => {
    if (!checkoutId || !orderId) return;
    if (isConfirmingPaymentRef.current) return;

    try {
      if (isManual) setIsVerifyingPayment(true);

      // 1. First check if webhook already marked order as paid in DB
      const { data: dbOrder } = await supabase
        .from('orders')
        .select('*, drivers(user_id, users(full_name, phone_number))')
        .eq('id', orderId)
        .maybeSingle();

      let isPaid = dbOrder?.payment_status === 'paid';
      let verifiedStatus = isPaid ? 'paid' : null;

      // 2. Otherwise verify server-side via Edge Function (never expose Chargily secret in client)
      if (!isPaid) {
        const { data: verifyData, error: verifyErr } = await supabase.functions.invoke('chargily-checkout', {
          body: { action: 'verify', checkoutId, orderId }
        });

        if (verifyErr) {
          if (isManual) toast.error('تعذر الاتصال ببوابة شارجيلي للتحقق من العملية.');
          return;
        }
        verifiedStatus = verifyData?.status;
        isPaid = verifiedStatus === 'paid';
      }

      if (isPaid) {
        isConfirmingPaymentRef.current = true;
        toast.loading('تم التحقق من الدفع بنجاح! جاري تثبيت الحجز وتنبيه السائق...', { id: 'confirm-payment' });

        localStorage.removeItem('mazar_chargily_checkout_id');
        localStorage.removeItem('mazar_chargily_checkout_url');
        localStorage.removeItem('mazar_pending_chargily_order_id');
        localStorage.setItem('mazar_active_order_id', orderId);
        setPendingPayment(null);

        const { data: updatedOrder } = await supabase.from('orders')
          .select('*, drivers(user_id, users(full_name, phone_number))')
          .eq('id', orderId)
          .maybeSingle();

        if (updatedOrder) {
          setCurrentOrderId(updatedOrder.id);
          setOfferedRide(updatedOrder);
          setPickup(updatedOrder.pickup_address);
          setDropoff(updatedOrder.dropoff_address);
          if (updatedOrder.dropoff_latitude && updatedOrder.dropoff_longitude) {
            setDropoffCoords([updatedOrder.dropoff_latitude, updatedOrder.dropoff_longitude]);
          }
          setRideStatus('active');
          lastOrderStatusRef.current = updatedOrder.status;

          if (updatedOrder.driver_id) {
            const driverUserId = updatedOrder.drivers?.user_id;
            sendPushNotification({
              title: '🎉 تم دفع الرحلة إلكترونياً وقبولها!',
              message: `قام المعتمر ${userName || ''} بدفع قيمة الرحلة إلكترونياً (${updatedOrder.total_amount} د.ج). توجه لنقطة الانطلاق!`,
              targetDriverId: updatedOrder.driver_id,
              targetUserId: driverUserId,
              targetUrl: '/'
            }).catch(console.error);
          }
        }

        ringBellSafe('bell');
        pushWebNotification({
          title: 'تم تأكيد الدفع بنجاح 💳',
          message: 'تم تأكيد الدفع عبر Chargily! السائق في طريقه إليك.',
          type: 'order',
          orderId,
        });
        toast.success('تم تأكيد الدفع بنجاح عبر Chargily! السائق في طريقه إليك 🚗💳', { id: 'confirm-payment', duration: 7000 });
        fetchData(orderId);
        fetchPastTrips();
      } else if (['failed', 'canceled', 'expired'].includes(verifiedStatus)) {
        localStorage.removeItem('mazar_chargily_checkout_id');
        localStorage.removeItem('mazar_chargily_checkout_url');
        localStorage.removeItem('mazar_pending_chargily_order_id');
        setPendingPayment(null);
        toast.error(verifiedStatus === 'failed' ? 'فشلت عملية الدفع في شارجيلي. يمكنك المحاولة مجدداً أو الدفع نقداً.' : 'تم إلغاء عملية الدفع.');
      } else if (isManual) {
        toast('عملية الدفع لم تكتمل بعد على صفحة شارجيلي. يرجى إتمام الدفع أو المحاولة مجدداً.', { icon: '⏳' });
      }
    } catch (err) {
      console.error('Error verifying chargily checkout:', err);
      if (isManual) toast.error('خطأ في التحقق من الدفع: ' + err.message);
    } finally {
      if (isManual) setIsVerifyingPayment(false);
      isConfirmingPaymentRef.current = false;
    }
  };

  const cancelPendingPaymentState = () => {
    localStorage.removeItem('mazar_chargily_checkout_id');
    localStorage.removeItem('mazar_chargily_checkout_url');
    localStorage.removeItem('mazar_pending_chargily_order_id');
    setPendingPayment(null);
    toast('تم إلغاء حالة الدفع الإلكتروني. يمكنك اختيار الدفع نقداً أو إعادة المحاولة.');
  };

  useEffect(() => {
    const handleFocusOrResume = () => {
      const cid = localStorage.getItem('mazar_chargily_checkout_id');
      const oid = localStorage.getItem('mazar_pending_chargily_order_id');
      if (cid && oid) {
        verifyAndConfirmPayment(cid, oid, false);
      }
    };

    const handleDeepLinkPayment = (e) => {
      const detail = e?.detail || {};
      const cid = localStorage.getItem('mazar_chargily_checkout_id');
      const oid = detail.order_id || localStorage.getItem('mazar_pending_chargily_order_id');
      if (detail.payment_status === 'failed') {
        toast.error('لم تكتمل عملية الدفع عبر شارجيلي. يمكنك المحاولة مجدداً أو اختيار الدفع نقداً.');
        return;
      }
      if (cid && oid) {
        verifyAndConfirmPayment(cid, oid, true);
      }
    };

    window.addEventListener('focus', handleFocusOrResume);
    window.addEventListener('mazar:payment-callback', handleDeepLinkPayment);
    const handleVis = () => {
      if (document.visibilityState === 'visible') handleFocusOrResume();
    };
    document.addEventListener('visibilitychange', handleVis);

    return () => {
      window.removeEventListener('focus', handleFocusOrResume);
      window.removeEventListener('mazar:payment-callback', handleDeepLinkPayment);
      document.removeEventListener('visibilitychange', handleVis);
    };
  }, []);

  const fetchData = async (forcedOrderId = null) => {
    // Fetch exchange rate from admin_settings
    try {
      const { data: rateRow } = await supabase
        .from('admin_settings')
        .select('value')
        .eq('key', 'exchange_rate')
        .maybeSingle();
      if (rateRow?.value) {
        setSarToDzdRate(parseSarToDzd(rateRow.value, 65));
      }
    } catch (_) {}

    // Fetch approved packages with their nested steps and driver details
    const { data, error } = await supabase
      .from('driver_packages')
      .select(`
        *,
        package_steps(*),
        drivers(users(full_name))
      `)
      .eq('status', 'approved');
      
    if (data && !error) {
      const mappedPackages = data.map(pkg => ({
        id: pkg.id,
        driver_id: pkg.driver_id,
        driverName: pkg.drivers?.users?.full_name || 'سائق مزار',
        title: pkg.title,
        totalPrice: pkg.price_dzd - (pkg.discount_dzd || 0),
        originalPrice: pkg.price_dzd,
        details: pkg.details || 'باقة تشمل عدة محطات',
        steps: pkg.package_steps?.sort((a,b) => a.step_order - b.step_order).map(step => ({
          id: step.id,
          title: step.title,
          startTime: step.start_time,
          endTime: step.end_time,
          price: step.price_dzd
        })) || []
      }));
      setAvailablePackages(mappedPackages);
    }

    const { data: offersData } = await supabase
      .from('driver_offers')
      .select('*, drivers(users(full_name))')
      .eq('status', 'approved');
      
    if (offersData) {
      setAvailableOffers(offersData);
    }

    // Restore active order
    const targetOrderId = forcedOrderId || currentOrderId || localStorage.getItem('mazar_active_order_id');
    let foundActiveOrder = null;

    if (targetOrderId) {
      const { data: directOrder } = await supabase.from('orders')
        .select('*, drivers(user_id, users(full_name, phone_number))')
        .eq('id', targetOrderId)
        .maybeSingle();
      if (directOrder && ['pending', 'pending_driver_approval', 'driver_offered', 'accepted', 'picking_up', 'in_transit'].includes(directOrder.status)) {
        foundActiveOrder = directOrder;
      }
    }

    if (!foundActiveOrder) {
      const targetUserId = propUserId || userId || localStorage.getItem('userId');
      let resolvedCustomerId = targetUserId;
      if (!resolvedCustomerId) {
        const currentName = userName || initialUserName;
        if (currentName) {
          const { data: userData } = await supabase.from('users').select('id').eq('full_name', currentName).limit(1).maybeSingle();
          resolvedCustomerId = userData?.id;
        }
      }
      if (resolvedCustomerId) {
        const { data: activeOrder } = await supabase.from('orders')
          .select('*, drivers(user_id, users(full_name, phone_number))')
          .eq('customer_id', resolvedCustomerId)
          .in('status', ['pending', 'pending_driver_approval', 'driver_offered', 'accepted', 'picking_up', 'in_transit'])
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        if (activeOrder) foundActiveOrder = activeOrder;
      }
    }

    if (foundActiveOrder) {
      setCurrentOrderId(foundActiveOrder.id);
      localStorage.setItem('mazar_active_order_id', foundActiveOrder.id);
      setPickup(foundActiveOrder.pickup_address);
      setDropoff(foundActiveOrder.dropoff_address);
      if (foundActiveOrder.pickup_latitude && foundActiveOrder.pickup_longitude) {
        setLocationCoords({ lat: foundActiveOrder.pickup_latitude, lng: foundActiveOrder.pickup_longitude });
      }
      if (foundActiveOrder.dropoff_latitude && foundActiveOrder.dropoff_longitude) {
        setDropoffCoords([foundActiveOrder.dropoff_latitude, foundActiveOrder.dropoff_longitude]);
      }
      setCurrentOrderType(foundActiveOrder.driver_id ? 'direct' : 'search');
      setOfferedRide(foundActiveOrder);
      lastOrderStatusRef.current = foundActiveOrder.status;

      if (['accepted', 'picking_up', 'in_transit'].includes(foundActiveOrder.status) || foundActiveOrder.payment_status === 'paid') {
        setRideStatus('active');
      } else if (foundActiveOrder.status === 'driver_offered') {
        setRideStatus('driver_offered');
        const storedCid = localStorage.getItem('mazar_chargily_checkout_id');
        const storedOid = localStorage.getItem('mazar_pending_chargily_order_id');
        if (storedCid && storedOid === foundActiveOrder.id) {
          verifyAndConfirmPayment(storedCid, foundActiveOrder.id, false);
        }
      } else {
        setRideStatus('requesting');
      }
    }
  };

  // Event-Driven & Visibility Sync (ZERO setInterval, ZERO Supabase Realtime!)
  const syncActiveOrderAndDriver = React.useCallback(async () => {
    if (!currentOrderId) return;

    const { data } = await supabase
      .from('orders')
      .select('*, drivers(user_id, current_latitude, current_longitude, users(full_name, phone_number))')
      .eq('id', currentOrderId)
      .maybeSingle();

    if (!data) return;

    if (data.drivers?.current_latitude && data.drivers?.current_longitude) {
      setDriverLiveCoords([data.drivers.current_latitude, data.drivers.current_longitude]);
    }
    if (data.dropoff_latitude && data.dropoff_longitude) {
      setDropoffCoords([data.dropoff_latitude, data.dropoff_longitude]);
    }

    const prevStatus = lastOrderStatusRef.current;
    const statusChanged = prevStatus !== data.status;
    lastOrderStatusRef.current = data.status;

    const driverName = data.drivers?.users?.full_name || 'الكابتن';

    if (data.status === 'driver_offered') {
      setRideStatus('driver_offered');
      setOfferedRide(data);
      if (statusChanged) {
        ringBellSafe('bell');
        const msg = `قدم الكابتن ${driverName} عرضاً بقيمة ${data.total_amount} د.ج لرحلتك. راجع العرض للموافقة.`;
        toast.success(`🚗 قدم ${driverName} عرض سعر جديد (${data.total_amount} د.ج)!`, { duration: 8000 });
        pushWebNotification({ title: '🚗 وصلك عرض سعر جديد لمشوارك!', message: msg, type: 'order', orderId: data.id });
        showExternalNotification({
          title: '🚗 وصلك عرض سعر جديد لمشوارك!',
          message: msg,
          url: '/'
        });
      }
    } else if (data.status === 'accepted') {
      setRideStatus('active');
      setOfferedRide(data);
      if (statusChanged) {
        ringBellSafe('bell');
        const msg = `الكابتن ${driverName} في طريقه إلى موقعك الآن.`;
        toast.success(`🎉 تم قبول طلبك! ${driverName} في طريقه إليك`);
        pushWebNotification({ title: 'تم قبول طلبك! السائق في طريقه إليك 🚗', message: msg, type: 'order', orderId: data.id });
        showExternalNotification({
          title: 'تم قبول طلبك! السائق في طريقه إليك 🚗',
          message: msg,
          url: '/'
        });
      }
    } else if (data.status === 'picking_up') {
      setRideStatus('active');
      setOfferedRide(data);
      if (statusChanged) {
        ringBellSafe('bell');
        const msg = `الكابتن ${driverName} وصل إلى نقطة الانطلاق وبانتظارك الآن.`;
        toast.success(`🚗 وصل السائق ${driverName} إلى موقعك وهو بانتظارك الآن!`, { duration: 8000 });
        pushWebNotification({ title: '🚗 وصل السائق إلى موقعك!', message: msg, type: 'order', orderId: data.id });
        showExternalNotification({
          title: '🚗 وصل السائق إلى موقعك!',
          message: msg,
          url: '/'
        });
      }
    } else if (data.status === 'in_transit') {
      setRideStatus('active');
      setOfferedRide(data);
      if (statusChanged) {
        ringBellSafe('bell');
        const msg = `أنتم الآن في طريقكم إلى: ${data.dropoff_address}. نتمنى لكم رحلة آمنة!`;
        toast.success('🚀 بدأت الرحلة الآن، نتمنى لكم رحلة سعيدة وآمنة!');
        pushWebNotification({ title: '🚀 بدأت الرحلة نحو الوجهة', message: msg, type: 'order', orderId: data.id });
        showExternalNotification({
          title: '🚀 بدأت الرحلة نحو الوجهة',
          message: msg,
          url: '/'
        });
      }
    } else if (data.status === 'pending' || data.status === 'pending_driver_approval') {
      setRideStatus('requesting');
      setOfferedRide(data);
    } else if (data.status === 'cancelled') {
      setRideStatus('idle');
      setOfferedRide(null);
      setCurrentOrderId(null);
      setDriverLiveCoords(null);
      lastOrderStatusRef.current = null;
      localStorage.removeItem('mazar_active_order_id');
      localStorage.removeItem('mazar_pending_chargily_order_id');
      localStorage.removeItem('mazar_chargily_checkout_id');
      localStorage.removeItem('mazar_chargily_checkout_url');
      setPendingPayment(null);
      if (statusChanged) {
        ringBellSafe('cancel');
        const msg = 'تم إلغاء الرحلة، يرجى طلب سائق آخر متاح.';
        toast.error('عذراً، اعتذر السائق عن تلبية هذا المشوار أو تم الإلغاء. يرجى طلب سائق آخر.');
        pushWebNotification({ title: 'إلغاء الرحلة ⚠️', message: msg, type: 'order', orderId: data.id });
        showExternalNotification({
          title: 'إلغاء الرحلة ⚠️',
          message: msg,
          url: '/'
        });
      }
    } else if (data.status === 'delivered') {
      setRideStatus('idle');
      setOfferedRide(null);
      setCurrentOrderId(null);
      setDriverLiveCoords(null);
      lastOrderStatusRef.current = null;
      localStorage.removeItem('mazar_active_order_id');
      localStorage.removeItem('mazar_pending_chargily_order_id');
      localStorage.removeItem('mazar_chargily_checkout_id');
      localStorage.removeItem('mazar_chargily_checkout_url');
      setPendingPayment(null);
      if (statusChanged) {
        ringBellSafe('bell');
        const msg = 'تم إنهاء الرحلة بنجاح. شكراً لاختيارك مزار! نتمنى لك عمرة مقبولة وزيارة مباركة.';
        toast.success('✨ وصلت إلى وجهتك بسلامة الله. تم إنهاء الرحلة بنجاح!');
        pushWebNotification({ title: 'وصلت إلى وجهتك بسلامة الله ✨', message: msg, type: 'order', orderId: data.id });
        showExternalNotification({
          title: 'وصلت إلى وجهتك بسلامة الله ✨',
          message: msg,
          url: '/'
        });
        fetchPastTrips();
        if (data.driver_id) {
          setRatingValue(5);
          setRatingComment('');
          setRatingModal({ orderId: data.id, driverId: data.driver_id, driverName });
        }
      }
    }
  }, [currentOrderId]);

  useEffect(() => {
    if (!currentOrderId) return;

    let cancelled = false;
    let syncTimerId = null;
    let broadcastChannel = null;

    const scheduleNextSync = () => {
      if (syncTimerId) clearTimeout(syncTimerId);
      if (cancelled || document.visibilityState !== 'visible') return;
      syncTimerId = setTimeout(async () => {
        if (cancelled || document.visibilityState !== 'visible') return;
        await syncActiveOrderAndDriver();
        scheduleNextSync();
      }, 12000);
    };

    const handleResumeOrPush = () => {
      if (document.visibilityState === 'visible') {
        syncActiveOrderAndDriver();
        scheduleNextSync();
      } else if (syncTimerId) {
        clearTimeout(syncTimerId);
        syncTimerId = null;
      }
    };

    const handlePush = () => {
      syncActiveOrderAndDriver();
      setChatRefreshKey((k) => k + 1);
    };

    syncActiveOrderAndDriver();
    scheduleNextSync();

    try {
      if (typeof BroadcastChannel !== 'undefined') {
        broadcastChannel = new BroadcastChannel('mazar-sync');
        broadcastChannel.onmessage = () => {
          syncActiveOrderAndDriver();
          setChatRefreshKey((k) => k + 1);
        };
      }
    } catch (_) {}

    document.addEventListener('visibilitychange', handleResumeOrPush);
    window.addEventListener('focus', handleResumeOrPush);
    window.addEventListener('mazar:push-received', handlePush);

    return () => {
      cancelled = true;
      if (syncTimerId) clearTimeout(syncTimerId);
      if (broadcastChannel) {
        try { broadcastChannel.close(); } catch (_) {}
      }
      document.removeEventListener('visibilitychange', handleResumeOrPush);
      window.removeEventListener('focus', handleResumeOrPush);
      window.removeEventListener('mazar:push-received', handlePush);
    };
  }, [currentOrderId, syncActiveOrderAndDriver]);

  // Global Pilgrim Chat & OneSignal Push Sync (ZERO Supabase Realtime — visible/active-only fallback!)
  useEffect(() => {
    const resolvedId = propUserId || userId || localStorage.getItem('userId');
    if (!resolvedId) return;

    let cancelled = false;
    let pollTimerId = null;
    let broadcastChannel = null;
    const isWeb = !isNativePlatform();

    const syncIncomingChats = async () => {
      try {
        let orderIds = pilgrimOrderIdsRef.current;
        if (!orderIds || orderIds.length === 0) {
          const { data: ordRows } = await supabase
            .from('orders')
            .select('id')
            .eq('customer_id', resolvedId)
            .not('driver_id', 'is', null)
            .order('created_at', { ascending: false })
            .limit(20);
          if (ordRows) {
            orderIds = ordRows.map((r) => r.id);
            pilgrimOrderIdsRef.current = orderIds;
          }
        }
        if (!orderIds || orderIds.length === 0) return;

        const { data: msgRows, error: msgErr } = await supabase
          .from('ride_messages')
          .select('id, order_id, sender_role, sender_name, message, created_at')
          .in('order_id', orderIds)
          .order('created_at', { ascending: false })
          .limit(10);

        if (msgErr || !msgRows) return;

        let unread = 0;
        const newlyReceived = [];
        msgRows.forEach((m) => {
          const isFromDriver = m.sender_role !== 'pilgrim';
          if (isFromDriver) {
            let lastReadAt = 0;
            try {
              const saved = localStorage.getItem(`mazar_chat_last_read_${m.order_id}`);
              if (saved) lastReadAt = new Date(saved).getTime();
            } catch (_) {}
            const msgTime = m.created_at ? new Date(m.created_at).getTime() : 0;
            if (msgTime > lastReadAt) unread += 1;
          }

          if (!knownChatMsgIdsRef.current.has(m.id)) {
            knownChatMsgIdsRef.current.add(m.id);
            if (hasInitChatPollRef.current && isFromDriver) {
              newlyReceived.push(m);
            }
          }
        });
        hasInitChatPollRef.current = true;
        setUnreadChatsCount(unread);

        if (newlyReceived.length > 0) {
          const latest = newlyReceived[0];
          const isOpenForThisOrder =
            chatTargetRef.current?.orderId === latest.order_id ||
            (Array.isArray(chatTargetRef.current?.orderIds) && chatTargetRef.current.orderIds.includes(latest.order_id));
          setChatRefreshKey((k) => k + 1);
          if (!isOpenForThisOrder) {
            const title = `💬 رسالة جديدة من ${latest.sender_name || 'السائق'}`;
            ringBellSafe('chat');
            toast(title + ': ' + latest.message, { icon: '💬', duration: 6000 });
            pushWebNotification({
              title,
              message: latest.message,
              type: 'chat',
              orderId: latest.order_id,
            });
            showExternalNotification({
              title,
              message: latest.message,
              url: '/',
            });
          }
        }
      } catch (_) {}
    };

    const schedulePoll = () => {
      if (pollTimerId) clearTimeout(pollTimerId);
      if (cancelled || document.visibilityState !== 'visible') return;
      if (!currentOrderId && activeTab !== 'chats') return;
      pollTimerId = setTimeout(async () => {
        if (cancelled || document.visibilityState !== 'visible') return;
        await syncIncomingChats();
        schedulePoll();
      }, 20000);
    };

    syncIncomingChats();
    schedulePoll();

    try {
      if (typeof BroadcastChannel !== 'undefined') {
        broadcastChannel = new BroadcastChannel('mazar-sync');
        broadcastChannel.onmessage = () => {
          syncIncomingChats();
          setChatRefreshKey((k) => k + 1);
        };
      }
    } catch (_) {}

    const onPush = (ev) => {
      setWebPushPerm(getWebPushStatus().permission);
      if (isWeb) {
        ringBellSafe('bell');
        const detail = ev?.detail || {};
        if (detail?.title || detail?.body) {
          pushWebNotification({
            title: detail.title || 'إشعار جديد من مزار',
            message: detail.body || detail.message || 'لديك تحديث جديد في رحلتك',
            type: detail?.data?.type === 'chat_message' ? 'chat' : 'order',
            orderId: detail?.data?.orderId || null,
          });
        }
      }
      syncIncomingChats();
      syncActiveOrderAndDriver();
    };

    const onVisOrFocus = () => {
      setWebPushPerm(getWebPushStatus().permission);
      if (document.visibilityState === 'visible') {
        syncIncomingChats();
        schedulePoll();
      } else if (pollTimerId) {
        clearTimeout(pollTimerId);
        pollTimerId = null;
      }
    };

    window.addEventListener('mazar:push-received', onPush);
    window.addEventListener('focus', onVisOrFocus);
    document.addEventListener('visibilitychange', onVisOrFocus);

    return () => {
      cancelled = true;
      if (pollTimerId) clearTimeout(pollTimerId);
      if (broadcastChannel) {
        try { broadcastChannel.close(); } catch (_) {}
      }
      window.removeEventListener('mazar:push-received', onPush);
      window.removeEventListener('focus', onVisOrFocus);
      document.removeEventListener('visibilitychange', onVisOrFocus);
    };
  }, [propUserId, userId, currentOrderId, activeTab, syncActiveOrderAndDriver, ringBellSafe, pushWebNotification]);

  const submitDriverRating = async (e) => {
    e.preventDefault();
    if (!ratingModal?.orderId || !ratingModal?.driverId) return;
    setIsSubmittingRating(true);
    try {
      const targetCustomerId = propUserId || userId || localStorage.getItem('userId');
      const { error } = await supabase.from('ride_ratings').insert([
        {
          order_id: ratingModal.orderId,
          driver_id: ratingModal.driverId,
          customer_id: targetCustomerId || null,
          rating: ratingValue,
          comment: ratingComment.trim() || null
        }
      ]);

      if (error && error.code !== '23505') {
        throw error;
      }

      // Compute updated average driver rating
      const { data: allRatings } = await supabase
        .from('ride_ratings')
        .select('rating')
        .eq('driver_id', ratingModal.driverId);

      if (allRatings && allRatings.length > 0) {
        const avg = allRatings.reduce((s, r) => s + Number(r.rating || 5), 0) / allRatings.length;
        await supabase.from('drivers').update({ rating: Number(avg.toFixed(2)) }).eq('id', ratingModal.driverId);
      }

      toast.success('شكراً لتقييمك! بارك الله فيك 🌟');
      setRatingModal(null);
    } catch (err) {
      toast.error('تعذر حفظ التقييم: ' + (err.message || 'تأكد من تشغيل supabase_upgrade_v2.sql'));
    } finally {
      setIsSubmittingRating(false);
    }
  };

  const handleRequestRide = async (type = 'search', predefinedData = null) => {
    let finalPickup = pickup;
    let finalDropoff = dropoff;
    let price = null;
    let targetDriverId = null;
    
    if (type !== 'search' && predefinedData) {
       finalPickup = predefinedData.pickup || pickup || 'موقعي الحالي';
       finalDropoff = predefinedData.dropoff;
       price = predefinedData.price;
       targetDriverId = predefinedData.driver_id;
    }

    if (!finalPickup || !finalDropoff) return toast.error('يرجى تحديد نقطة الانطلاق والوجهة');
    
    toast.loading('جاري إنشاء الطلب...', { id: 'order-create' });
    setCurrentOrderType(type);
    setRideStatus('requesting');
    setOfferedRide(null);

    // استخراج الإحداثيات إن كانت مدونة في العنوان أو محددة مسبقاً
    let orderCoords = locationCoords;
    if (!orderCoords && finalPickup) {
      const match = finalPickup.match(/(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)/);
      if (match) {
        orderCoords = { lat: parseFloat(match[1]), lng: parseFloat(match[2]) };
      }
    }

    // Get authenticated user ID strictly
    let customerId = propUserId || userId || localStorage.getItem('userId');
    if (!customerId && userName) {
      const { data: userData } = await supabase.from('users').select('id').eq('full_name', userName).limit(1).maybeSingle();
      if (userData) customerId = userData.id;
    }
    if (!customerId) {
      toast.dismiss('order-create');
      setRideStatus('idle');
      return toast.error('يرجى تسجيل الدخول أولاً لطلب مشوار');
    }

    const initialStatus = targetDriverId ? 'pending_driver_approval' : 'pending';

    // إنشاء الطلب في قاعدة البيانات أولاً دون تأخير
    const { data, error } = await supabase.from('orders').insert([{
      customer_id: customerId,
      driver_id: targetDriverId || null,
      pickup_address: finalPickup,
      dropoff_address: finalDropoff,
      status: initialStatus,
      total_amount: price || 0,
      pickup_latitude: orderCoords?.lat || null,
      pickup_longitude: orderCoords?.lng || null,
      dropoff_latitude: dropoffCoords ? dropoffCoords[0] : null,
      dropoff_longitude: dropoffCoords ? dropoffCoords[1] : null
    }]).select();

    toast.dismiss('order-create');
    
    if (error) {
      toast.error('خطأ في إنشاء الطلب: ' + error.message);
      setRideStatus('idle');
      return;
    }
    
    if (data && data.length > 0) {
      const newOrderId = data[0].id;
      setSelectedPackage(null);
      setCurrentOrderId(newOrderId);
      lastOrderStatusRef.current = initialStatus;
      localStorage.setItem('mazar_active_order_id', newOrderId);
      toast.success('تم إنشاء طلبك! نحن بانتظار رد السائقين.');

      // التموقع فقط إذا لم تكن الإحداثيات محددة وكان الانطلاق "موقعي الحالي"
      if (!orderCoords && finalPickup === 'موقعي الحالي') {
        getReliablePosition().then(async (freshPos) => {
          if (freshPos) {
            const freshCoords = { lat: freshPos.lat, lng: freshPos.lng };
            setLocationCoords(freshCoords);
            await supabase.from('orders').update({
              pickup_latitude: freshPos.lat,
              pickup_longitude: freshPos.lng
            }).eq('id', newOrderId);
          }
        }).catch(err => console.log('Location detection skipped:', err));
      }

      // Trigger WhatsApp Admin Notification in background
      supabase.functions.invoke('whatsapp-notify', {
        body: {
          customer_name: userName || 'معتمر',
          pickup: finalPickup,
          dropoff: finalDropoff
        }
      }).catch(err => console.error('Failed to trigger whatsapp notify:', err));

      // Trigger OneSignal Push Notification via send-push Edge Function
      if (targetDriverId) {
        supabase.from('drivers').select('user_id').eq('id', targetDriverId).maybeSingle().then(({ data: dUser }) => {
          sendPushNotification({
            title: '⭐ طلب مشوار مخصص موجه إليك مباشرة!',
            message: `طلب المعتمر ${userName || 'معتمر'} عرضك: من ${finalPickup} إلى ${finalDropoff} (${price || 0} د.ج)`,
            targetDriverId: targetDriverId,
            targetUserId: dUser?.user_id,
            targetUrl: '/',
            data: { orderId: newOrderId, type: 'direct_order' }
          }).catch(console.error);
        });
      } else {
        supabase
          .from('drivers')
          .select('user_id')
          .eq('is_online', true)
          .eq('status', 'approved')
          .then(({ data: onlineDrivers }) => {
            const driverUserIds = (onlineDrivers || [])
              .map(d => d.user_id)
              .filter(Boolean);
            return sendPushNotification({
              title: '🚗 طلب توصيل جديد متاح!',
              message: `المعتمر ${userName || 'معتمر'} يطلب مشواراً: من ${finalPickup} إلى ${finalDropoff}`,
              userIds: driverUserIds.length > 0 ? driverUserIds : null,
              targetRole: 'driver',
              allowRoleFallback: true,
              targetUrl: '/',
              data: { orderId: newOrderId, type: 'new_order' }
            });
          })
          .catch(err => console.error('Failed to trigger OneSignal push:', err));
      }

      notifyLocalTabs('order-updated', { orderId: newOrderId });

      sendPushNotification({
        title: '📋 طلب رحلة جديد في المنصة',
        message: `طلب من ${userName || 'معتمر'}: من ${finalPickup} إلى ${finalDropoff}`,
        targetRole: 'admin',
        targetUrl: '/',
        data: { orderId: newOrderId, type: 'admin_new_order' }
      }).catch(() => {});

      fetchPastTrips();
    }
  };

  const acceptOffer = async () => {
    if (!currentOrderId || !offeredRide?.total_amount) return;
    toast.loading('جاري تجهيز الدفع عبر Chargily...', { id: 'payment' });
    try {
      const frontendBase = (import.meta.env.VITE_FRONTEND_BASE_URL || 'https://taskiin.vercel.app').replace(/\/+$/, '');
      const isLocalhost = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
      const redirectBase = isLocalhost ? frontendBase : window.location.origin;

      const appFlag = isNativePlatform() ? '&from_app=1' : '';
      const successRedirectUrl = `${redirectBase}/?payment_status=success&order_id=${currentOrderId}${appFlag}`;
      const failureRedirectUrl = `${redirectBase}/?payment_status=failed&order_id=${currentOrderId}${appFlag}`;

      const { data, error } = await supabase.functions.invoke('chargily-checkout', {
        body: {
          bookingId: currentOrderId,
          amount: offeredRide.total_amount,
          successUrl: successRedirectUrl,
          failureUrl: failureRedirectUrl,
          webhookEndpoint: `${SUPABASE_URL}/functions/v1/chargily-webhook`,
          customerName: userName,
          customerEmail: userEmail,
          customerPhone: userPhone
        }
      });

      if (error || !data?.checkout_url) {
        throw new Error(error?.message || data?.error || 'تعذر إنشاء جلسة الدفع عبر Chargily');
      }

      const checkoutUrl = data.checkout_url;
      const checkoutId = data.id;

      localStorage.setItem('mazar_active_order_id', currentOrderId);
      localStorage.setItem('mazar_pending_chargily_order_id', currentOrderId);
      localStorage.setItem('mazar_chargily_checkout_id', checkoutId);
      localStorage.setItem('mazar_chargily_checkout_url', checkoutUrl);

      setPendingPayment({
        checkoutId,
        checkoutUrl,
        orderId: currentOrderId,
        amount: offeredRide.total_amount
      });

      toast.dismiss('payment');
      toast.success('تم فتح صفحة الدفع عبر شارجيلي... أكمل الدفع وسيتم تأكيد حجزك تلقائياً!', { duration: 6000 });

      if (window.NativeBridge && typeof window.NativeBridge.openBrowser === 'function') {
        window.NativeBridge.openBrowser(checkoutUrl);
      } else {
        const win = window.open(checkoutUrl, '_blank');
        if (!win) {
          window.location.href = checkoutUrl;
        }
      }
    } catch (err) {
      console.error('Payment error:', err);
      toast.error('حدث خطأ أثناء إعداد الدفع: ' + err.message, { id: 'payment' });
    }
  };

  const acceptOfferCash = async () => {
    if (!currentOrderId) return;
    toast.loading('جاري تأكيد حجز المشوار نقداً...', { id: 'cash-payment' });
    try {
      const { error } = await supabase.from('orders').update({
        status: 'accepted',
        payment_method: 'cash',
        payment_status: 'pending'
      }).eq('id', currentOrderId);

      if (error) throw error;
      localStorage.setItem('mazar_active_order_id', currentOrderId);
      lastOrderStatusRef.current = 'accepted';
      setRideStatus('active');
      if (offeredRide) {
        setOfferedRide(prev => ({ ...prev, status: 'accepted', payment_method: 'cash', payment_status: 'pending' }));
        if (offeredRide.driver_id) {
          const directUserId = offeredRide.drivers?.user_id;
          const sendAcceptPush = (dUserId) =>
            sendPushNotification({
              title: '🎉 وافق المعتمر على عرضك!',
              message: `وافق المعتمر ${userName || ''} على مشوارك بقيمة ${offeredRide.total_amount} د.ج (نقداً عند السائق). توجه لنقطة الانطلاق!`,
              targetDriverId: offeredRide.driver_id,
              targetUserId: dUserId,
              targetUrl: '/'
            }).catch(console.error);

          if (directUserId) {
            sendAcceptPush(directUserId);
          } else {
            supabase.from('drivers').select('user_id').eq('id', offeredRide.driver_id).maybeSingle().then(({ data: dUser }) => {
              sendAcceptPush(dUser?.user_id);
            });
          }
        }
      }
      toast.success('تم تأكيد المشوار بنجاح! سيتم الدفع نقداً عند السائق.', { id: 'cash-payment' });
      notifyLocalTabs('order-updated', { orderId: currentOrderId });
    } catch (err) {
      toast.error('حدث خطأ: ' + err.message, { id: 'cash-payment' });
    }
  };

  const rejectOffer = async () => {
    const rejectedDriverId = offeredRide?.driver_id;
    const directRejectedUserId = offeredRide?.drivers?.user_id;
    const { error } = await supabase.from('orders').update({ status: 'pending', driver_id: null, total_amount: 0 }).eq('id', currentOrderId);
    if (error) {
      toast.error('خطأ: ' + error.message);
      return;
    }

    if (rejectedDriverId) {
      const sendRejectPush = (dUserId) =>
        sendPushNotification({
          title: 'اعتذار عن قبول العرض',
          message: 'اعتذر المعتمر عن قبول عرض السعر المقترح، يمكنك تقديم عرض آخر إذا رغبت.',
          targetDriverId: rejectedDriverId,
          targetUserId: dUserId,
          targetUrl: '/'
        }).catch(console.error);

      if (directRejectedUserId) {
        sendRejectPush(directRejectedUserId);
      } else {
        supabase.from('drivers').select('user_id').eq('id', rejectedDriverId).maybeSingle().then(({ data: dUser }) => {
          sendRejectPush(dUser?.user_id);
        });
      }
    }

    lastOrderStatusRef.current = 'pending';
    setRideStatus('requesting');
    setOfferedRide(null);
    notifyLocalTabs('order-updated', { orderId: currentOrderId });
    toast.error('تم رفض العرض، ننتظر عرضاً من سائق آخر...');
  };

  const cancelRequest = async () => {
    if (!currentOrderId) return;
    if (offeredRide?.status === 'in_transit') {
      return toast.error('لا يمكن إلغاء الرحلة بعد انطلاقها. يرجى التواصل مع السائق أو الدعم.');
    }
    if (offeredRide?.payment_status === 'paid') {
      return toast.error('تم دفع هذه الرحلة إلكترونياً. للإلغاء والاسترداد يرجى التواصل مع الدعم.');
    }
    if (['accepted', 'picking_up'].includes(offeredRide?.status)) {
      if (!window.confirm('السائق في طريقه إليك حالياً. هل أنت متأكد من إلغاء الطلب؟')) return;
    }

    const cancellingOrderId = currentOrderId;
    const { data: cancelledOrder, error } = await supabase
      .from('orders')
      .update({ status: 'cancelled' })
      .eq('id', cancellingOrderId)
      .select('id, driver_id, pickup_address, dropoff_address, drivers(user_id)')
      .maybeSingle();

    if (error) {
      toast.error('خطأ: ' + error.message);
      return;
    }

    const resolvedDriverId = cancelledOrder?.driver_id || offeredRide?.driver_id || null;
    let resolvedDriverUserId = cancelledOrder?.drivers?.user_id || offeredRide?.drivers?.user_id || null;

    if (resolvedDriverId && !resolvedDriverUserId) {
      try {
        const { data: dUser } = await supabase
          .from('drivers')
          .select('user_id')
          .eq('id', resolvedDriverId)
          .maybeSingle();
        resolvedDriverUserId = dUser?.user_id || null;
      } catch (_) {}
    }

    if (resolvedDriverId || resolvedDriverUserId) {
      const routeText = cancelledOrder?.pickup_address && cancelledOrder?.dropoff_address
        ? ` (${cancelledOrder.pickup_address} ← ${cancelledOrder.dropoff_address})`
        : '';
      await sendPushNotification({
        title: '⚠️ قام المعتمر بإلغاء المشوار',
        message: `قام المعتمر ${userName || ''} بإلغاء طلب المشوار${routeText}. يمكنك استقبال طلبات أخرى الآن.`,
        targetDriverId: resolvedDriverId,
        targetUserId: resolvedDriverUserId,
        targetUrl: '/',
        data: { orderId: cancellingOrderId, type: 'order_cancelled', urgent: true }
      }).catch(console.error);
    }

    lastOrderStatusRef.current = null;
    setRideStatus('idle');
    setOfferedRide(null);
    setCurrentOrderId(null);
    setDriverLiveCoords(null);
    setPendingPayment(null);
    localStorage.removeItem('mazar_active_order_id');
    localStorage.removeItem('mazar_pending_chargily_order_id');
    localStorage.removeItem('mazar_chargily_checkout_id');
    localStorage.removeItem('mazar_chargily_checkout_url');
    notifyLocalTabs('order-updated', { orderId: cancellingOrderId });
    toast.success('تم إلغاء الطلب بنجاح.');
  };

  const handleGetLocation = async () => {
    toast.loading('جاري تحديد موقعك...', { id: 'loc' });
    try {
      const pos = await getReliablePosition();
      if (pos) {
        setLocationCoords({ lat: pos.lat, lng: pos.lng });
        setPickup(`موقعي الحالي (${pos.lat.toFixed(4)}, ${pos.lng.toFixed(4)})`);
        toast.success('تم تحديد موقعك بنجاح!', { id: 'loc' });
      } else {
        toast.error('لم نتمكن من تحديد موقعك، يرجى تفعيل الـ GPS', { id: 'loc' });
      }
    } catch (e) {
      toast.error('حدث خطأ أثناء تحديد الموقع', { id: 'loc' });
    }
  };

  return (
    <div className="flex min-h-screen bg-gray-50 font-sans text-gray-900" dir="rtl">
      
      {/* Sidebar */}
      <aside className="w-64 bg-white border-l border-gray-100 p-6 flex flex-col fixed md:relative z-20 h-full hidden md:flex shadow-sm">
        <div className="flex items-center gap-3 mb-10 cursor-pointer hover:opacity-80 transition" onClick={onGoHome}>
          <img src="/logo-app.png" alt="مزار" className="w-10 h-10 rounded-xl shadow-md object-cover" />
          <span className="text-2xl font-black text-transparent bg-clip-text bg-gradient-to-r from-red-700 to-orange-600">مزار</span>
        </div>

        <nav className="flex-1 space-y-2">
          <button 
            type="button"
            onClick={() => setActiveTab('book')}
            className={`w-full flex items-center gap-3 p-3 rounded-xl font-bold transition text-right ${
              activeTab === 'book' 
                ? 'bg-orange-50 text-orange-600 shadow-2xs' 
                : 'text-gray-500 hover:bg-gray-50'
            }`}
          >
            <Home size={20} /> حجز رحلة
          </button>
          <button 
            type="button"
            onClick={() => { setActiveTab('history'); fetchPastTrips(); }}
            className={`w-full flex items-center justify-between p-3 rounded-xl font-bold transition text-right ${
              activeTab === 'history' 
                ? 'bg-orange-50 text-orange-600 shadow-2xs' 
                : 'text-gray-500 hover:bg-gray-50'
            }`}
          >
            <div className="flex items-center gap-3">
              <Clock size={20} /> رحلاتي السابقة
            </div>
            {pastTrips.length > 0 && (
              <span className="bg-gray-100 text-gray-700 text-xs px-2 py-0.5 rounded-full font-bold">
                {pastTrips.length}
              </span>
            )}
          </button>
          <button 
            type="button"
            onClick={() => { setActiveTab('chats'); setChatRefreshKey((k) => k + 1); }}
            className={`w-full flex items-center justify-between p-3 rounded-xl font-bold transition text-right ${
              activeTab === 'chats' 
                ? 'bg-orange-50 text-orange-600 shadow-2xs' 
                : 'text-gray-500 hover:bg-gray-50'
            }`}
          >
            <div className="flex items-center gap-3">
              <MessageCircle size={20} /> المحادثات
            </div>
            {unreadChatsCount > 0 && (
              <span className="bg-red-600 text-white text-xs px-2 py-0.5 rounded-full font-black animate-pulse">
                {unreadChatsCount}
              </span>
            )}
          </button>
          <button 
            type="button"
            onClick={() => setActiveTab('payment')}
            className={`w-full flex items-center gap-3 p-3 rounded-xl font-bold transition text-right ${
              activeTab === 'payment' 
                ? 'bg-orange-50 text-orange-600 shadow-2xs' 
                : 'text-gray-500 hover:bg-gray-50'
            }`}
          >
            <CreditCard size={20} /> طرق الدفع
          </button>
          <button 
            type="button"
            onClick={() => setActiveTab('settings')}
            className={`w-full flex items-center gap-3 p-3 rounded-xl font-bold transition text-right ${
              activeTab === 'settings' 
                ? 'bg-orange-50 text-orange-600 shadow-2xs' 
                : 'text-gray-500 hover:bg-gray-50'
            }`}
          >
            <Settings size={20} /> الإعدادات
          </button>
        </nav>

        <div className="pt-6 border-t border-gray-100 mt-auto">
          <div 
            onClick={() => {
              setActiveTab('settings');
              setIsEditingProfile(true);
              setEditForm({
                full_name: userName || '',
                phone_number: userPhone || '',
                email: userEmail || '',
                hotel: pickup || 'فندق أبراج الكسوة'
              });
            }}
            className="flex items-center gap-3 mb-4 p-2 rounded-2xl hover:bg-orange-50/70 cursor-pointer transition group"
            title="تعديل الملف الشخصي"
          >
            <div className="w-10 h-10 bg-orange-100 rounded-full flex items-center justify-center text-orange-500 group-hover:scale-105 transition-transform shrink-0">
              <User size={20} />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between">
                <p className="font-bold text-sm text-gray-800 truncate">{userName}</p>
                <Pencil size={12} className="text-gray-400 group-hover:text-orange-500 mr-1" />
              </div>
              <p className="text-xs text-gray-400 font-bold">معتمر / حاج • تعديل</p>
            </div>
          </div>
          <button onClick={onLogout} className="w-full flex items-center gap-3 p-3 text-red-500 hover:bg-red-50 rounded-xl font-bold transition">
            <LogOut size={20} /> تسجيل الخروج
          </button>
        </div>
      </aside>

      {/* Main Area */}
      <main className="flex-1 min-w-0 w-full p-4 md:p-8 h-screen overflow-y-auto overflow-x-hidden pb-24 md:pb-8">
        <div className="flex justify-between items-center mb-6 bg-white p-4 rounded-3xl shadow-sm border border-gray-100 md:hidden">
           <div className="flex items-center gap-2 cursor-pointer" onClick={onGoHome}>
             <img src="/logo-circle.png" alt="مزار" className="w-8 h-8 rounded-full shadow-sm object-cover" />
             <span className="text-xl font-black text-transparent bg-clip-text bg-gradient-to-r from-red-700 to-orange-600">مزار</span>
           </div>
           <div className="flex items-center gap-2">
              <WebNotificationBell
                notifications={webNotifications}
                onMarkAllRead={markAllWebNotificationsRead}
                onNotificationClick={(item) => {
                  if (item.type === 'chat') setActiveTab('chats');
                  else setActiveTab('book');
                }}
                userRole="pilgrim"
                identity={{ userId: propUserId || userId, role: 'pilgrim', userName }}
              />
              <button onClick={onLogout} className="text-red-500 p-1.5"><LogOut size={20} /></button>
            </div>
        </div>

        <div className="flex justify-between items-center hidden md:flex mb-8">
          <div>
            <h1 className="text-2xl font-black text-gray-800">
              {activeTab === 'book' && 'حجز رحلة وزيارة مزارات'}
              {activeTab === 'history' && 'سجل رحلاتي السابقة'}
              {activeTab === 'chats' && 'محادثاتي مع السائقين'}
              {activeTab === 'payment' && 'طرق الدفع والمعاملات'}
              {activeTab === 'settings' && 'الإعدادات والملف الشخصي'}
            </h1>
            <p className="text-xs text-gray-400 font-bold mt-0.5">
              أهلاً بك يا {userName || 'معتمرنا الكريم'} في رحاب مزار
            </p>
          </div>
          <WebNotificationBell
            notifications={webNotifications}
            onMarkAllRead={markAllWebNotificationsRead}
            onNotificationClick={(item) => {
              if (item.type === 'chat') setActiveTab('chats');
              else setActiveTab('book');
            }}
            userRole="pilgrim"
            identity={{ userId: propUserId || userId, role: 'pilgrim', userName }}
          />
        </div>

        {!isNativePlatform() && webPushPerm !== 'granted' && (
          <div className="bg-gradient-to-r from-orange-500/10 via-amber-500/10 to-red-500/10 border border-orange-300/60 rounded-2xl p-3.5 mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-orange-500 text-white flex items-center justify-center shrink-0 shadow-xs">
                <Bell size={18} />
              </div>
              <div>
                <p className="font-black text-xs text-gray-900">فعّل جرس التنبيهات وإشعارات المتصفح</p>
                <p className="text-[11px] text-gray-600 font-bold">
                  ليصلك رنين الجرس وإشعار فوري عند وصول عرض من السائق أو رسالة جديدة.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={async () => {
                unlockAudio();
                const ok = await requestNotificationPermission({ userId: propUserId || userId, role: 'pilgrim', userName });
                setWebPushPerm(getWebPushStatus().permission);
                if (ok) {
                  playBellAlert();
                  toast.success('تم تفعيل تنبيهات المتصفح والجرس بنجاح! 🔔');
                } else {
                  toast('يرجى السماح بالإشعارات من المتصفح ليصلك التنبيه');
                }
              }}
              className="bg-gradient-to-r from-orange-500 to-red-500 hover:from-orange-600 hover:to-red-600 text-white font-black text-xs px-4 py-2.5 rounded-xl shadow-sm transition shrink-0"
            >
              🔔 تفعيل الجرس والإشعارات
            </button>
          </div>
        )}

        {activeTab === 'book' && (
        <div className="grid lg:grid-cols-3 gap-6">
          
          {/* Main Action Area */}
          <div className="lg:col-span-2 space-y-6">
            {!selectedPackage ? (
            <>
            <div className="bg-white rounded-3xl p-8 shadow-sm border border-gray-100 relative overflow-hidden">
              <h2 className="text-2xl font-black mb-6 text-gray-800">أين وجهتك القادمة؟</h2>
              
              {rideStatus === 'idle' && (
                <div className="space-y-4">
                  <div className="relative flex gap-2 items-center">
                    <div className="relative flex-1">
                      <div className="absolute right-4 top-1/2 -translate-y-1/2"><div className="w-4 h-4 rounded-full border-4 border-orange-500"></div></div>
                      <input type="text" value={pickup} onChange={e => setPickup(e.target.value)} className="w-full bg-gray-50 rounded-2xl py-4 pr-12 pl-4 border border-gray-200 focus:border-orange-500 outline-none text-gray-800 font-bold transition" />
                    </div>
                    <button onClick={handleGetLocation} className="bg-orange-100 text-orange-600 p-4 rounded-2xl hover:bg-orange-200 transition" title="تحديد موقعي">
                      <Navigation size={24} />
                    </button>
                  </div>
                  {/* Destination Database Selector */}
                  <div className="space-y-2">
                    <label className="block text-xs font-black text-gray-500 mr-1">الوجهة المقصودة (اختر من مزارات ومعالم مكة والمدينة)</label>
                    <div 
                      onClick={() => setIsSelectingDropoff(!isSelectingDropoff)} 
                      className="relative flex items-center justify-between bg-gray-50 hover:bg-orange-50/50 p-4 rounded-2xl border-2 border-gray-200 hover:border-orange-400 cursor-pointer transition shadow-xs"
                    >
                      <div className="flex items-center gap-3">
                        <div className="text-red-500"><MapPin size={22} /></div>
                        <div>
                          {dropoff ? (
                            <div className="flex items-center gap-2">
                              <span className="font-black text-gray-800 text-base">{dropoff}</span>
                              <span className="text-[10px] bg-red-100 text-red-700 px-2 py-0.5 rounded-full font-bold">وجهة محددة</span>
                            </div>
                          ) : (
                            <span className="font-bold text-gray-400 text-sm">اضغط لاختيار وجهتك من مزارات مكة والمدينة...</span>
                          )}
                        </div>
                      </div>
                      <ChevronDown size={20} className={`text-gray-400 transition-transform ${isSelectingDropoff ? 'rotate-180 text-orange-500' : ''}`} />
                    </div>

                    {/* Expandable Destination Picker Modal / Drawer */}
                    {isSelectingDropoff && (
                      <div className="bg-white rounded-3xl p-4 border border-orange-200 shadow-xl space-y-4 animate-in fade-in zoom-in-95 duration-200">
                        {/* City Toggle Tabs */}
                        <div className="grid grid-cols-2 gap-2 bg-gray-100 p-1 rounded-2xl">
                          <button
                            type="button"
                            onClick={() => setDestCityTab('makkah')}
                            className={`py-2.5 rounded-xl font-black text-sm flex items-center justify-center gap-2 transition ${destCityTab === 'makkah' ? 'bg-white text-orange-600 shadow-sm' : 'text-gray-500 hover:text-gray-800'}`}
                          >
                            <span>🕋</span> مكة المكرمة
                          </button>
                          <button
                            type="button"
                            onClick={() => setDestCityTab('madinah')}
                            className={`py-2.5 rounded-xl font-black text-sm flex items-center justify-center gap-2 transition ${destCityTab === 'madinah' ? 'bg-white text-green-600 shadow-sm' : 'text-gray-500 hover:text-gray-800'}`}
                          >
                            <span>🕌</span> المدينة المنورة
                          </button>
                        </div>

                        {/* Search Input Filter */}
                        <div className="relative">
                          <div className="absolute right-3.5 top-1/2 -translate-y-1/2 text-gray-400"><SearchIcon size={18} /></div>
                          <input
                            type="text"
                            value={destSearchQuery}
                            onChange={(e) => setDestSearchQuery(e.target.value)}
                            placeholder="ابحث عن اسم المعلم، المسجد، الفندق أو المحطة..."
                            className="w-full bg-gray-50 rounded-xl py-2.5 pr-10 pl-3 border border-gray-200 focus:border-orange-500 outline-none text-xs font-bold text-gray-800"
                          />
                        </div>

                        {/* Category Filter Chips */}
                        <div className="flex gap-1.5 overflow-x-auto pb-1 text-xs">
                          {[
                            { id: 'all', label: 'الكل' },
                            { id: 'mosque', label: 'المساجد' },
                            { id: 'historical', label: 'المزارات التاريخية' },
                            { id: 'holy_sites', label: 'المشاعر' },
                            { id: 'station', label: 'المحطات والمطارات' },
                            { id: 'hotel', label: 'الفنادق' }
                          ].map(cat => (
                            <button
                              key={cat.id}
                              type="button"
                              onClick={() => setDestCategory(cat.id)}
                              className={`whitespace-nowrap px-3 py-1 rounded-lg font-bold transition ${destCategory === cat.id ? 'bg-orange-500 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}
                            >
                              {cat.label}
                            </button>
                          ))}
                        </div>

                        {/* Places List */}
                        <div className="max-h-60 overflow-y-auto space-y-1.5 pr-1 divide-y divide-gray-50">
                          {DESTINATIONS_DB
                            .filter(place => place.city === destCityTab)
                            .filter(place => destCategory === 'all' || place.category === destCategory)
                            .filter(place => !destSearchQuery || place.name.includes(destSearchQuery) || place.categoryName.includes(destSearchQuery))
                            .map(place => (
                              <div
                                key={place.id}
                                onClick={() => {
                                  setDropoff(place.name);
                                  setDropoffCoords([place.lat, place.lng]);
                                  setIsSelectingDropoff(false);
                                  toast.success(`تم تحديد الوجهة: ${place.name} 📍`);
                                }}
                                className={`flex items-center justify-between p-3 rounded-xl cursor-pointer transition ${dropoff === place.name ? 'bg-orange-50 border border-orange-200' : 'hover:bg-gray-50'}`}
                              >
                                <div className="flex items-center gap-2.5">
                                  <span className="text-xl">{place.icon}</span>
                                  <div>
                                    <p className="font-black text-xs text-gray-800">{place.name}</p>
                                    <p className="text-[10px] text-gray-400 font-bold">{place.categoryName}</p>
                                  </div>
                                </div>
                                {dropoff === place.name && (
                                  <div className="text-orange-500"><Check size={18} /></div>
                                )}
                              </div>
                            ))}
                        </div>

                        {/* Custom Input Option */}
                        <div className="pt-2 border-t border-gray-100">
                          <p className="text-[11px] font-bold text-gray-400 mb-1.5">أو اكتب وجهة مخصصة يدويًا:</p>
                          <input
                            type="text"
                            value={dropoff}
                            onChange={(e) => {
                              setDropoff(e.target.value);
                              setDropoffCoords(null);
                            }}
                            placeholder="مثال: فندق دار الإيمان جراند..."
                            className="w-full bg-gray-50 rounded-xl py-2 px-3 border border-gray-200 text-xs font-bold text-gray-700 outline-none focus:border-orange-500"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                  <button onClick={() => handleRequestRide('search')} className="w-full bg-gradient-to-r from-red-600 to-orange-500 text-white font-black text-lg py-4 rounded-2xl shadow-lg hover:shadow-xl hover:-translate-y-1 transition-all mt-4 flex items-center justify-center gap-2">
                    <SearchIcon size={24} /> إنشاء الطلب والبحث عن سائق
                  </button>
                  <p className="text-center text-sm font-bold text-gray-400 mt-2">الدفع يتم بأمان عبر Chargily</p>
                </div>
              )}

              {rideStatus === 'requesting' && (
                <div className="py-16 flex flex-col items-center justify-center text-orange-600">
                  <div className="relative w-24 h-24 mb-6">
                    <div className="absolute inset-0 border-4 border-orange-200 rounded-full animate-ping opacity-75"></div>
                    <div className="absolute inset-0 border-4 border-t-orange-600 rounded-full animate-spin"></div>
                    <div className="absolute inset-0 flex items-center justify-center"><Navigation size={32} className="text-orange-500" /></div>
                  </div>
                  <p className="font-black text-xl animate-pulse text-center mb-6">
                    {currentOrderType !== 'search' ? 'جاري الاتصال بالسائق...' : 'جاري البحث عن أفضل سائق لك...'}
                  </p>
                  <div className="flex gap-3">
                    <button onClick={syncActiveOrderAndDriver} className="px-6 py-3 bg-orange-50 text-orange-600 border border-orange-200 font-bold rounded-xl hover:bg-orange-100 transition shadow-sm flex items-center gap-2">
                      <RefreshCw size={16} /> تحديث الحالة
                    </button>
                    <button onClick={cancelRequest} className="px-8 py-3 bg-red-50 text-red-500 border border-red-100 font-bold rounded-xl hover:bg-red-100 transition shadow-sm">
                      إلغاء الطلب
                    </button>
                  </div>
                </div>
              )}

              {rideStatus === 'driver_offered' && offeredRide && offeredRide.payment_status !== 'paid' && offeredRide.status !== 'accepted' && (
                <div className="bg-orange-50 p-8 rounded-3xl border border-orange-200 ring-4 ring-orange-50 relative overflow-hidden">
                  <div className="absolute top-0 right-0 w-full h-2 bg-gradient-to-r from-orange-400 to-red-500"></div>
                  <h3 className="font-black text-xl mb-6 text-gray-800">
                    تم العثور على سائق!
                  </h3>
                  <div className="flex flex-col sm:flex-row gap-6 items-center bg-white p-6 rounded-2xl shadow-sm mb-6">
                    <div className="w-20 h-20 bg-gray-100 rounded-full flex items-center justify-center shadow-inner">
                      <User className="text-gray-400" size={40} />
                    </div>
                    <div className="flex-1 text-center sm:text-right">
                      <h3 className="font-black text-2xl text-gray-800 mb-1">السائق {offeredRide.drivers?.users?.full_name}</h3>
                      <p className="text-gray-500 font-bold mb-2">يعرض عليك توصيلك مقابل:</p>
                      <div className="text-3xl font-black text-red-600">{offeredRide.total_amount} د.ج</div>
                    </div>
                  </div>
                  {pendingPayment && pendingPayment.orderId === currentOrderId ? (
                    <div className="bg-gradient-to-br from-amber-50 to-orange-50 border-2 border-orange-300 rounded-2xl p-5 shadow-sm space-y-4">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-orange-500 text-white flex items-center justify-center animate-pulse shrink-0">
                          <CreditCard size={20} />
                        </div>
                        <div>
                          <p className="font-black text-gray-900 text-base">جاري إتمام الدفع عبر شارجيلي (Chargily) 💳</p>
                          <p className="text-gray-600 text-xs font-bold mt-0.5">صفحة الدفع مفتوحة الآن. فور إتمام الدفع بالبطاقة، سيتم تأكيد المشوار وتنبيه السائق تلقائياً!</p>
                        </div>
                      </div>

                      <div className="flex flex-col sm:flex-row gap-2.5">
                        <button
                          onClick={() => verifyAndConfirmPayment(pendingPayment.checkoutId, pendingPayment.orderId, true)}
                          disabled={isVerifyingPayment}
                          className="flex-1 bg-gradient-to-r from-orange-500 to-amber-600 text-white font-black py-3 px-4 rounded-xl shadow hover:shadow-lg transition flex items-center justify-center gap-2"
                        >
                          <RefreshCw size={16} className={isVerifyingPayment ? 'animate-spin' : ''} />
                          التحقق من حالة الدفع الآن
                        </button>

                        {pendingPayment.checkoutUrl && (
                          <button
                            onClick={() => {
                              if (window.NativeBridge && typeof window.NativeBridge.openBrowser === 'function') {
                                window.NativeBridge.openBrowser(pendingPayment.checkoutUrl);
                              } else {
                                const win = window.open(pendingPayment.checkoutUrl, '_blank');
                                if (!win) window.location.href = pendingPayment.checkoutUrl;
                              }
                            }}
                            className="bg-white border border-gray-300 text-gray-700 font-bold py-3 px-3 rounded-xl hover:bg-gray-50 transition flex items-center justify-center gap-1.5 text-sm"
                          >
                            <ExternalLink size={16} /> فتح صفحة الدفع
                          </button>
                        )}

                        <button
                          onClick={cancelPendingPaymentState}
                          className="bg-white border border-red-200 text-red-500 font-bold py-3 px-3 rounded-xl hover:bg-red-50 transition text-sm"
                        >
                          إلغاء والعودة
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-col sm:flex-row gap-3">
                      <button onClick={acceptOffer} className="flex-1 bg-gradient-to-r from-red-600 to-orange-500 text-white font-black py-4 px-3 rounded-2xl shadow-lg hover:shadow-xl hover:-translate-y-0.5 transition flex items-center justify-center gap-2">
                        <CreditCard size={18} /> دفع بالبطاقة (Chargily)
                      </button>
                      <button onClick={acceptOfferCash} className="flex-1 bg-gradient-to-r from-green-600 to-emerald-600 text-white font-black py-4 px-3 rounded-2xl shadow-lg hover:shadow-xl hover:-translate-y-0.5 transition flex items-center justify-center gap-2">
                        <Wallet size={18} /> دفع نقداً عند الوصول
                      </button>
                      <button onClick={rejectOffer} className="bg-white border-2 border-red-200 text-red-500 font-bold py-4 px-6 rounded-2xl hover:bg-red-50 transition">
                        رفض العرض
                      </button>
                    </div>
                  )}
                </div>
              )}

              {rideStatus === 'active' && (
                <div className="bg-orange-50 p-8 rounded-3xl border border-orange-200 ring-4 ring-orange-50 relative overflow-hidden">
                  <div className="absolute top-0 right-0 w-full h-2 bg-gradient-to-r from-orange-400 to-red-500"></div>
                  <div className="flex items-center justify-between gap-3 mb-4 flex-wrap">
                    <h3 className="font-black text-xl text-gray-800 flex items-center gap-2">
                      <span className="w-3 h-3 rounded-full bg-green-500 animate-pulse"></span>
                      {offeredRide?.status === 'picking_up' ? 'الكابتن وصل إلى موقعك وهو بانتظارك 🚗' :
                       offeredRide?.status === 'in_transit' ? 'الرحلة جارية نحو وجهتك 🚀' :
                       'السائق قبل طلبك وفي طريقه إليك'}
                    </h3>
                    <button
                      type="button"
                      onClick={syncActiveOrderAndDriver}
                      className="bg-white hover:bg-orange-100 text-orange-600 border border-orange-200 px-3 py-1.5 rounded-xl text-xs font-black flex items-center gap-1.5 transition shadow-xs"
                    >
                      <RefreshCw size={14} /> تحديث الموقع
                    </button>
                  </div>

                  {/* Payment Status Alert Banner (Strict payment_status check) */}
                  {offeredRide?.payment_status === 'paid' ? (
                    <div className="bg-emerald-50 border-2 border-emerald-300 rounded-2xl p-4 mb-6 shadow-sm flex items-center justify-between gap-4">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 bg-emerald-500 text-white rounded-xl flex items-center justify-center shadow-md shrink-0">
                          <Check size={22} />
                        </div>
                        <div>
                          <p className="font-black text-emerald-900 text-base">تم الدفع إلكترونياً بنجاح عبر Chargily 💳</p>
                          <p className="text-emerald-700 text-xs font-bold mt-0.5">المبلغ مدفوع بالكامل بالبطاقة الذهبية / CIB - لا يُطلب منك دفع أي مبلغ نقدي للسائق عند الوصول.</p>
                        </div>
                      </div>
                      <span className="bg-emerald-600 text-white text-xs font-black px-3 py-1.5 rounded-full shrink-0 shadow-sm">
                        مدفوع بالكامل
                      </span>
                    </div>
                  ) : pendingPayment && pendingPayment.orderId === currentOrderId ? (
                    <div className="bg-amber-50 border-2 border-orange-300 rounded-2xl p-4 mb-6 shadow-sm space-y-3">
                      <div className="flex items-center justify-between gap-3">
                        <p className="font-black text-gray-900 text-sm">جاري إتمام الدفع عبر شارجيلي (Chargily) 💳</p>
                        <button
                          onClick={() => verifyAndConfirmPayment(pendingPayment.checkoutId, pendingPayment.orderId, true)}
                          disabled={isVerifyingPayment}
                          className="bg-orange-500 text-white text-xs font-black px-3 py-1.5 rounded-xl flex items-center gap-1"
                        >
                          <RefreshCw size={13} className={isVerifyingPayment ? 'animate-spin' : ''} /> تحقق الآن
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="bg-amber-50 border-2 border-amber-300 rounded-2xl p-4 mb-6 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 bg-amber-500 text-white rounded-xl flex items-center justify-center shadow-md shrink-0">
                          <Wallet size={22} />
                        </div>
                        <div>
                          <p className="font-black text-amber-900 text-base">طريقة الدفع: نقداً عند السائق 💵</p>
                          <p className="text-amber-700 text-xs font-bold mt-0.5">يرجى تسليم المبلغ ({offeredRide?.total_amount} د.ج) نقداً للسائق أو الدفع بالبطاقة الآن.</p>
                        </div>
                      </div>
                      {Number(offeredRide?.total_amount) >= 100 && (
                        <button
                          type="button"
                          onClick={acceptOffer}
                          className="bg-gradient-to-r from-red-600 to-orange-500 text-white text-xs font-black px-4 py-2.5 rounded-xl shrink-0 shadow-sm hover:shadow transition flex items-center gap-1.5"
                        >
                          <CreditCard size={14} /> أو ادفع بشارجيلي
                        </button>
                      )}
                    </div>
                  )}

                  {/* Interactive Live Route Map */}
                  <RideMap 
                    pickupAddress={pickup} 
                    dropoffAddress={dropoff} 
                    pickupCoords={locationCoords ? [locationCoords.lat, locationCoords.lng] : null}
                    dropoffCoords={dropoffCoords}
                    driverCoords={driverLiveCoords}
                    rideStatus={offeredRide?.status}
                    height="360px"
                    className="mb-6"
                  />

                  <div className="flex flex-col sm:flex-row gap-6 items-center bg-white p-6 rounded-2xl shadow-sm mb-6">
                    <div className="w-20 h-20 bg-gray-100 rounded-full flex items-center justify-center shadow-inner">
                      <User className="text-gray-400" size={40} />
                    </div>
                    <div className="flex-1 text-center sm:text-right">
                      <h3 className="font-black text-2xl text-gray-800 mb-1">السائق {offeredRide?.drivers?.users?.full_name || 'سائق مزار'}</h3>
                      <div className="text-sm font-bold text-gray-500 flex items-center justify-center sm:justify-start gap-2 mt-1">
                        <Wallet size={16} className="text-orange-500" />
                        <span>{offeredRide?.payment_status === 'paid' ? 'الدفع: إلكتروني مكتمل ومؤكد' : 'الدفع: نقداً عند السائق'}</span>
                      </div>
                    </div>
                    <div className="text-2xl font-black text-orange-600">
                      {offeredRide?.total_amount} د.ج
                    </div>
                  </div>

                  {/* WhatsApp & In-App Chat direct contact with Driver */}
                  <div className="flex flex-col sm:flex-row gap-3 mb-4">
                    {offeredRide?.drivers?.users?.phone_number && (
                      <a 
                        href={`https://wa.me/${offeredRide.drivers.users.phone_number.replace(/\D/g, '')}`} 
                        target="_blank" 
                        rel="noopener noreferrer" 
                        className="flex-1 bg-[#25D366] text-white font-bold py-4 px-4 rounded-2xl hover:bg-[#1da851] transition shadow-md flex items-center justify-center gap-2"
                      >
                        <span>تواصل عبر واتساب</span>
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => setChatTarget({
                        orderId: currentOrderId,
                        otherUserId: offeredRide?.drivers?.user_id,
                        otherUserName: offeredRide?.drivers?.users?.full_name || 'السائق',
                        tripSummary: `${pickup} ← ${dropoff}`,
                      })}
                      className="flex-1 bg-blue-600 text-white font-bold py-4 px-4 rounded-2xl hover:bg-blue-700 transition shadow-md flex items-center justify-center gap-2"
                    >
                      <MessageCircle size={18} />
                      <span>محادثة السائق داخل التطبيق</span>
                    </button>
                  </div>

                  <button onClick={cancelRequest} className="w-full bg-red-100 text-red-600 font-black py-4 rounded-2xl hover:bg-red-200 transition">
                    إلغاء الطلب
                  </button>
                </div>
              )}
            </div>

            {/* Offers Section */}
            {rideStatus === 'idle' && availableOffers.length > 0 && (
              <div className="mb-8">
                <h2 className="text-2xl font-black mb-4 text-gray-800">أحدث عروض التوصيل المباشرة</h2>
                <div className="grid sm:grid-cols-2 gap-4">
                  {availableOffers.map(offer => (
                    <div key={offer.id} className="bg-white border border-gray-100 rounded-3xl p-6 hover:shadow-md transition hover:-translate-y-1 relative overflow-hidden group">
                      <div className="absolute top-0 right-0 w-1 h-full bg-blue-500"></div>
                      <div className="flex justify-between items-start mb-2">
                        <span className="bg-blue-50 text-blue-600 px-3 py-1 rounded-full text-xs font-bold">عرض توصيل</span>
                        <span className="text-xs text-gray-400 font-bold bg-gray-50 px-2 py-1 rounded-lg">السائق {offer.drivers?.users?.full_name}</span>
                      </div>
                      <h3 className="font-black text-xl text-gray-800 mb-2">{offer.title}</h3>
                      <p className="text-gray-500 text-sm mb-4 leading-relaxed">{offer.details}</p>
                      <div className="flex items-center justify-between border-t border-gray-100 pt-4">
                        <span className="font-black text-blue-600 text-lg">{offer.price_dzd} د.ج</span>
                        <button onClick={() => {
                          handleRequestRide('offer', { pickup: 'موقعي الحالي', dropoff: offer.title, price: offer.price_dzd, driver_id: offer.driver_id });
                        }} className="bg-blue-600 text-white px-5 py-2 rounded-xl font-bold text-sm hover:bg-blue-700 hover:shadow-lg transition">طلب التوصيلة</button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Packages Section */}
            {rideStatus === 'idle' && availablePackages.length > 0 && (
              <div>
                <h2 className="text-2xl font-black mb-4 text-gray-800">أو اختر من الباقات الجاهزة (جولات كاملة)</h2>
                <div className="grid sm:grid-cols-2 gap-4">
                  {availablePackages.map(pkg => (
                    <div 
                      key={pkg.id} 
                      onClick={() => setSelectedPackage(pkg)}
                      className="bg-gradient-to-br from-red-50 to-orange-50 border border-orange-100 rounded-3xl p-6 cursor-pointer hover:-translate-y-1 hover:shadow-md transition group relative overflow-hidden"
                    >
                      <div className="absolute -left-10 -top-10 w-32 h-32 bg-orange-500 rounded-full opacity-5 group-hover:scale-150 transition-transform duration-500"></div>
                      <div className="flex justify-between items-start mb-2 relative z-10">
                        <span className="bg-white text-orange-600 px-3 py-1 rounded-full text-xs font-bold shadow-sm">باقة سائق</span>
                      </div>
                      <h3 className="font-black text-xl text-gray-800 mb-1 relative z-10">{pkg.title}</h3>
                      <p className="text-gray-500 text-sm mb-4 relative z-10">{pkg.details}</p>
                      
                      <div className="flex items-center justify-between border-t border-orange-200/50 pt-4 relative z-10">
                        <div>
                          <p className="text-xs text-gray-400 line-through">{pkg.originalPrice} د.ج</p>
                          <p className="font-black text-red-600 text-lg">{pkg.totalPrice} د.ج</p>
                        </div>
                        <div className="bg-orange-500 text-white w-8 h-8 rounded-full flex items-center justify-center group-hover:rotate-12 transition-transform">
                          <Navigation2 size={16} className="-rotate-90" />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
            </>
            ) : (
              // Selected Package Detail View
              <div className="bg-white rounded-3xl p-8 shadow-sm border border-gray-100 relative overflow-hidden">
                <button onClick={() => setSelectedPackage(null)} className="absolute top-6 left-6 text-gray-400 hover:text-gray-700 transition">
                  <User size={24} className="hidden" /> {/* Placeholder for back icon if needed */}
                  <span className="font-bold border-b border-gray-400">العودة</span>
                </button>
                
                <h2 className="text-3xl font-black mb-2 text-gray-800">{selectedPackage.title}</h2>
                <p className="text-gray-500 mb-8">{selectedPackage.details} - بواسطة {selectedPackage.driverName}</p>
                
                <div className="bg-gray-50 p-6 rounded-3xl mb-10 border border-gray-100">
                  <div className="flex justify-between items-center mb-6">
                    <div>
                      <p className="text-gray-400 text-sm font-bold">الثمن الإجمالي للرحلة</p>
                      <div className="flex items-end gap-2">
                        <span className="text-3xl font-black text-red-600">{selectedPackage.totalPrice} د.ج</span>
                        <span className="text-gray-400 line-through mb-1">{selectedPackage.originalPrice} د.ج</span>
                      </div>
                    </div>
                    <div className="bg-green-100 text-green-600 px-4 py-2 rounded-xl font-black text-sm border border-green-200">
                      توفير {selectedPackage.originalPrice - selectedPackage.totalPrice} د.ج!
                    </div>
                  </div>
                  <button onClick={() => {
                    handleRequestRide('package', { pickup: pickup || 'موقعي الحالي', dropoff: selectedPackage.title, price: selectedPackage.totalPrice, driver_id: selectedPackage.driver_id });
                  }} className="w-full bg-gradient-to-r from-red-600 to-orange-500 text-white font-black text-lg py-4 rounded-2xl shadow-lg hover:shadow-xl hover:-translate-y-1 transition-all">
                    حجز الباقة الآن
                  </button>
                </div>

                <h3 className="font-black text-xl text-gray-800 mb-6">مسار الرحلة والمحطات</h3>
                
                <div className="relative pl-6">
                  {/* Timeline Line */}
                  <div className="absolute right-6 top-6 bottom-6 w-1 bg-gradient-to-b from-orange-500 to-red-500 rounded-full opacity-20 hidden md:block"></div>
                  
                  <div className="space-y-6 relative">
                    {selectedPackage.steps.map((step, idx) => (
                      <div key={step.id} className="relative flex flex-col md:flex-row gap-6 md:items-stretch group">
                        
                        {/* Timeline Node */}
                        <div className="hidden md:flex flex-col items-center">
                          <div className="w-12 h-12 rounded-full bg-white border-4 border-orange-100 flex items-center justify-center z-10 group-hover:border-orange-500 transition-colors shadow-sm">
                            <span className="font-black text-orange-500">{idx + 1}</span>
                          </div>
                        </div>

                        {/* Card Content */}
                        <div className="flex-1 bg-white border border-gray-100 p-6 rounded-3xl shadow-sm group-hover:shadow-md transition-shadow relative overflow-hidden">
                          {idx !== selectedPackage.steps.length - 1 && (
                             <div className="absolute left-1/2 -bottom-4 w-8 h-8 md:hidden text-orange-300">
                               <Navigation2 size={24} className="rotate-180 mx-auto" />
                             </div>
                          )}
                          <div className="flex justify-between items-start mb-4">
                            <h4 className="font-black text-xl text-gray-800">{step.title}</h4>
                            <span className="text-orange-600 font-bold bg-orange-50 px-3 py-1 rounded-xl text-sm">{step.price} د.ج</span>
                          </div>
                          
                          <div className="flex items-center gap-6 text-sm font-bold text-gray-500">
                            <div className="flex items-center gap-2">
                              <Clock size={16} className="text-gray-400" /> من {step.startTime}
                            </div>
                            <div className="flex items-center gap-2">
                              <Clock size={16} className="text-gray-400" /> إلى {step.endTime}
                            </div>
                          </div>
                        </div>
                        
                      </div>
                    ))}
                  </div>
                </div>

              </div>
            )}
          </div>

          {/* Side Info */}
          <div className="space-y-6">
            <div className="bg-white rounded-3xl p-6 shadow-sm border border-gray-100">
              <div className="flex justify-between items-center mb-4">
                <h3 className="font-black text-gray-800 flex items-center gap-2 text-lg">
                  <Clock size={22} className="text-orange-500" />
                  رحلاتي السابقة
                </h3>
                {pastTrips.length > 0 && (
                  <button 
                    type="button"
                    onClick={() => { setActiveTab('history'); fetchPastTrips(); }}
                    className="text-xs text-orange-600 font-bold hover:underline"
                  >
                    عرض الكل ({pastTrips.length})
                  </button>
                )}
              </div>
              <div className="space-y-3">
                {pastTrips.length === 0 ? (
                  <div className="bg-gray-50 p-6 rounded-2xl border border-gray-100 text-center text-gray-500 font-bold text-sm">
                    لا توجد رحلات سابقة
                  </div>
                ) : (
                  pastTrips.slice(0, 2).map((trip) => (
                    <div 
                      key={trip.id} 
                      onClick={() => { setActiveTab('history'); fetchPastTrips(); }}
                      className="bg-gray-50 hover:bg-orange-50/60 transition p-3.5 rounded-2xl border border-gray-100 cursor-pointer space-y-1.5"
                    >
                      <div className="flex justify-between items-center text-xs">
                        <span className="font-bold text-gray-500">
                          {trip.created_at ? new Date(trip.created_at).toLocaleDateString('ar-DZ') : ''}
                        </span>
                        <span className={`px-2 py-0.5 rounded-full font-bold ${
                          trip.status === 'delivered' ? 'bg-green-100 text-green-700' :
                          trip.status === 'cancelled' ? 'bg-red-100 text-red-600' :
                          'bg-orange-100 text-orange-700'
                        }`}>
                          {trip.status === 'delivered' ? 'مكتملة' : trip.status === 'cancelled' ? 'ملغية' : 'قيد التنفيذ'}
                        </span>
                      </div>
                      <p className="font-black text-gray-800 text-sm truncate">{trip.dropoff_address}</p>
                      <div className="flex justify-between items-center text-xs font-bold text-gray-600">
                        <span className="truncate max-w-[140px]">من: {trip.pickup_address}</span>
                        <span className="text-orange-600 font-black">{trip.total_amount} د.ج</span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
            
            <div 
              onClick={() => setActiveTab('payment')}
              className="bg-gradient-to-br from-orange-500 to-red-500 rounded-3xl p-6 text-white shadow-lg relative overflow-hidden group hover:scale-[1.02] transition-transform cursor-pointer"
            >
              <div className="absolute right-0 bottom-0 opacity-10 group-hover:scale-110 transition-transform duration-500">
                <CreditCard size={120} className="-mr-4 -mb-4" />
              </div>
              <div className="flex items-center justify-between mb-2 relative z-10">
                <h3 className="font-black text-lg">طرق الدفع المتوفرة</h3>
                <span className="text-xs bg-white/20 backdrop-blur-md px-2.5 py-1 rounded-full font-bold">إدارة</span>
              </div>
              <p className="text-orange-100 font-bold text-sm mb-4 relative z-10">مدعوم بواسطة Chargily Pay (الذهبية / CIB)</p>
              <div className="bg-white/20 backdrop-blur-md p-4 rounded-2xl flex items-center justify-between relative z-10 border border-white/20">
                <span className="font-mono tracking-widest font-bold">بطاقتك الذهبية جاهزة</span>
                <CheckCircle2 size={24} />
              </div>
            </div>
          </div>

        </div>
        )}

        {/* View: Past Trips */}
        {activeTab === 'history' && (
          <div className="space-y-6 max-w-5xl mx-auto pb-10">
            <div className="flex justify-between items-center bg-white p-6 rounded-3xl shadow-sm border border-gray-100 flex-wrap gap-4">
              <div>
                <h2 className="text-2xl font-black text-gray-800 mb-1 flex items-center gap-2">
                  <Clock className="text-orange-500" size={28} />
                  رحلاتي السابقة
                </h2>
                <p className="text-gray-500 text-sm font-bold">
                  سجل كامل بجميع مشاويرك وزياراتك للمزارات الشريفة
                </p>
              </div>
              <div className="flex items-center gap-2 sm:gap-3 flex-wrap">
                {pastTrips.some((t) => !['accepted', 'picking_up', 'in_transit'].includes(t.status)) && (
                  <button
                    type="button"
                    onClick={handleClearPastTrips}
                    className="flex items-center gap-1.5 bg-red-50 hover:bg-red-100 text-red-600 font-bold px-3.5 py-2.5 rounded-2xl text-xs sm:text-sm transition border border-red-200"
                    title="حذف العروض والرحلات السابقة"
                  >
                    <Trash2 size={15} />
                    حذف السجل
                  </button>
                )}
                <button 
                  type="button"
                  onClick={fetchPastTrips} 
                  disabled={isLoadingTrips}
                  className="flex items-center gap-2 bg-gray-50 hover:bg-gray-100 text-gray-700 font-bold px-4 py-2.5 rounded-2xl text-sm transition border border-gray-200"
                >
                  <RefreshCw size={16} className={isLoadingTrips ? 'animate-spin text-orange-500' : ''} />
                  تحديث
                </button>
                <button 
                  type="button"
                  onClick={() => setActiveTab('book')}
                  className="flex items-center gap-2 bg-gradient-to-r from-red-600 to-orange-500 text-white font-bold px-5 py-2.5 rounded-2xl text-sm shadow-md hover:shadow-lg transition"
                >
                  <Home size={18} />
                  حجز رحلة جديدة
                </button>
              </div>
            </div>

            {isLoadingTrips ? (
              <div className="bg-white rounded-3xl p-16 text-center shadow-sm border border-gray-100 space-y-4">
                <div className="w-12 h-12 border-4 border-orange-500 border-t-transparent rounded-full animate-spin mx-auto"></div>
                <p className="font-bold text-gray-500">جاري تحميل سجل رحلاتك...</p>
              </div>
            ) : pastTrips.length === 0 ? (
              <div className="bg-white rounded-3xl p-16 text-center shadow-sm border border-gray-100 border-dashed space-y-5">
                <div className="w-20 h-20 bg-orange-50 text-orange-500 rounded-full flex items-center justify-center mx-auto shadow-inner">
                  <Car size={40} />
                </div>
                <div className="space-y-1">
                  <h3 className="text-xl font-black text-gray-800">لا توجد رحلات سابقة حتى الآن</h3>
                  <p className="text-gray-500 text-sm max-w-md mx-auto">
                    ابدأ الآن بحجز رحلتك لزيارة الحرمين الشريفين أو معالم ومزارات مكة المكرمة والمدينة المنورة.
                  </p>
                </div>
                <button 
                  type="button"
                  onClick={() => setActiveTab('book')}
                  className="bg-gradient-to-r from-red-600 to-orange-500 text-white font-black px-8 py-3.5 rounded-2xl shadow-md hover:shadow-lg transition inline-flex items-center gap-2"
                >
                  <Home size={20} /> احجز رحلتك الأولى الآن
                </button>
              </div>
            ) : (
              <div className="flex flex-col gap-4 w-full min-w-0">
                {pastTrips.map((trip) => {
                  const tripDate = trip.created_at 
                    ? new Date(trip.created_at).toLocaleDateString('ar-DZ', { 
                        weekday: 'long', 
                        year: 'numeric', 
                        month: 'long', 
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit'
                      })
                    : 'تاريخ غير محدد';
                  
                  const isDelivered = trip.status === 'delivered';
                  const isCancelled = trip.status === 'cancelled';
                  const isPending = ['pending', 'pending_driver_approval', 'driver_offered'].includes(trip.status);

                  return (
                    <div 
                      key={trip.id} 
                      className="bg-white rounded-3xl p-6 shadow-sm border border-gray-100 hover:shadow-md transition space-y-4"
                    >
                      <div className="flex justify-between items-start flex-wrap gap-2 border-b border-gray-100 pb-4">
                        <div className="flex items-center gap-3">
                          <div className={`p-3 rounded-2xl ${
                            isDelivered ? 'bg-green-50 text-green-600' :
                            isCancelled ? 'bg-red-50 text-red-500' :
                            'bg-orange-50 text-orange-600'
                          }`}>
                            <Car size={24} />
                          </div>
                          <div>
                            <span className="text-xs font-bold text-gray-400 block">{tripDate}</span>
                            <span className="text-xs font-mono text-gray-400">معرف الطلب: #{trip.id?.slice(0, 8)}</span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          <span className={`px-3 py-1 rounded-full text-xs font-black ${
                            isDelivered ? 'bg-green-100 text-green-700' :
                            isCancelled ? 'bg-red-100 text-red-700' :
                            isPending ? 'bg-yellow-100 text-yellow-800' :
                            'bg-blue-100 text-blue-800'
                          }`}>
                            {isDelivered ? 'مكتملة بنجاح' :
                             isCancelled ? 'ملغية' :
                             isPending ? 'قيد الانتظار' : 'جارية الآن'}
                          </span>

                          <span className="bg-orange-50 text-orange-700 font-black px-3 py-1 rounded-full text-xs">
                            {trip.payment_method === 'card' ? 'دفع إلكتروني (Chargily)' : 'دفع نقدي'}
                          </span>
                        </div>
                      </div>

                      {/* Path Details */}
                      <div className="grid md:grid-cols-2 gap-4">
                        <div className="space-y-3 bg-gray-50/70 p-4 rounded-2xl border border-gray-100">
                          <div className="flex items-start gap-3">
                            <div className="w-3 h-3 rounded-full bg-emerald-500 mt-1 shrink-0"></div>
                            <div>
                              <span className="text-[11px] font-bold text-gray-400 block">نقطة الانطلاق (Pickup)</span>
                              <span className="text-sm font-black text-gray-800">{trip.pickup_address}</span>
                            </div>
                          </div>
                          <div className="flex items-start gap-3">
                            <MapPin size={16} className="text-red-500 shrink-0 mt-0.5" />
                            <div>
                              <span className="text-[11px] font-bold text-gray-400 block">وجهة الوصول (Destination)</span>
                              <span className="text-sm font-black text-gray-800">{trip.dropoff_address}</span>
                            </div>
                          </div>
                        </div>

                        <div className="space-y-3 bg-gray-50/70 p-4 rounded-2xl border border-gray-100 flex flex-col justify-between">
                          <div className="flex justify-between items-center">
                            <span className="text-xs font-bold text-gray-500">السائق المخصص:</span>
                            <span className="text-sm font-black text-gray-800">
                              {trip.drivers?.users?.full_name || 'سائق معتمد من مزار'}
                            </span>
                          </div>

                          <div className="flex justify-between items-center border-t border-gray-200/50 pt-2">
                            <span className="text-xs font-bold text-gray-500">القيمة الإجمالية:</span>
                            <div className="text-left">
                              <span className="text-lg font-black text-transparent bg-clip-text bg-gradient-to-r from-red-600 to-orange-500">
                                {trip.total_amount} د.ج
                              </span>
                              {trip.total_amount > 0 && (
                                <span className="text-[11px] text-gray-400 font-bold block">
                                  ≈ {dzdToSar(trip.total_amount, sarToDzdRate)} ريال سعودي
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="pt-2 flex flex-wrap gap-2">
                            <button 
                              type="button"
                              onClick={() => {
                                setPickup(trip.pickup_address);
                                setDropoff(trip.dropoff_address);
                                setActiveTab('book');
                                toast.success('تم ملء تفاصيل الرحلة، يمكنك الآن إتمام الحجز!');
                              }}
                              className="flex-1 min-w-[110px] bg-white hover:bg-orange-50 text-orange-600 border border-orange-200 font-bold py-2 px-3 rounded-xl text-xs transition flex items-center justify-center gap-1.5 shadow-2xs"
                            >
                              <RefreshCw size={14} /> إعادة طلب
                            </button>
                            {isDelivered && (
                              <button
                                type="button"
                                onClick={async () => {
                                  const tId = toast.loading('جاري تجهيز الإيصال...');
                                  try {
                                    await downloadTripReceiptPdf(trip, userName, sarToDzdRate);
                                    toast.success('تم تحميل إيصال الرحلة (PDF)!', { id: tId });
                                  } catch (e) {
                                    toast.error('تعذر إنشاء الإيصال', { id: tId });
                                  }
                                }}
                                className="bg-slate-800 hover:bg-slate-900 text-white font-bold py-2 px-3 rounded-xl text-xs transition flex items-center justify-center gap-1.5 shadow-2xs shrink-0"
                                title="تحميل إيصال الرحلة PDF"
                              >
                                <FileText size={14} /> إيصال PDF
                              </button>
                            )}
                            {trip.driver_id && (
                              <button
                                type="button"
                                onClick={() => setChatTarget({
                                  orderId: trip.id,
                                  partnerKey: trip.drivers?.user_id || trip.driver_id,
                                  otherUserId: trip.drivers?.user_id,
                                  otherUserName: trip.drivers?.users?.full_name || 'السائق',
                                  tripSummary: `${trip.pickup_address} ← ${trip.dropoff_address}`,
                                })}
                                className="bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 font-bold py-2 px-3 rounded-xl text-xs transition flex items-center justify-center gap-1.5 shrink-0"
                                title="فتح المحادثة مع السائق"
                              >
                                <MessageCircle size={14} /> محادثة
                              </button>
                            )}
                            {!['accepted', 'picking_up', 'in_transit'].includes(trip.status) && (
                              <button
                                type="button"
                                onClick={() => handleDeletePastTrip(trip)}
                                className="bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 font-bold py-2 px-3 rounded-xl text-xs transition flex items-center justify-center gap-1 shrink-0"
                                title="حذف هذا العرض"
                              >
                                <Trash2 size={14} /> حذف
                              </button>
                            )}
                            {trip.drivers?.users?.phone_number && (
                              <a 
                                href={`https://wa.me/${trip.drivers.users.phone_number.replace(/\D/g, '')}`}
                                target="_blank"
                                rel="noreferrer"
                                className="bg-[#25D366] hover:bg-[#1eb855] text-white p-2 rounded-xl transition flex items-center justify-center shrink-0"
                                title="مراسلة السائق على واتساب"
                              >
                                <Phone size={16} />
                              </a>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* View: Conversations Inbox */}
        {activeTab === 'chats' && (
          <ConversationsPanel
            role="pilgrim"
            currentUserId={propUserId || userId || localStorage.getItem('userId')}
            currentUserName={userName}
            refreshKey={chatRefreshKey}
            onUnreadTotalChange={setUnreadChatsCount}
            onOpenChat={(target) => setChatTarget(target)}
          />
        )}

        {/* View: Payment Methods */}
        {activeTab === 'payment' && (
          <div className="space-y-6 max-w-5xl mx-auto pb-10">
            <div className="bg-white p-6 rounded-3xl shadow-sm border border-gray-100">
              <h2 className="text-2xl font-black text-gray-800 mb-1 flex items-center gap-2">
                <CreditCard className="text-orange-500" size={28} />
                طرق الدفع والبطاقات
              </h2>
              <p className="text-gray-500 text-sm font-bold">
                خيارات دفع آمنة وسهلة بالدينار الجزائري مباشرة للمعتمرين في مكة والمدينة
              </p>
            </div>

            <div className="grid md:grid-cols-2 gap-6">
              {/* Chargily Card */}
              <div className="bg-gradient-to-br from-gray-900 via-gray-800 to-black rounded-3xl p-7 text-white shadow-xl relative overflow-hidden border border-gray-700/50 flex flex-col justify-between">
                <div className="absolute right-0 top-0 w-64 h-64 bg-orange-500/10 rounded-full blur-3xl pointer-events-none"></div>
                
                <div>
                  <div className="flex justify-between items-start mb-6">
                    <div>
                      <div className="flex items-center gap-2 mb-1">
                        <span className="font-mono text-xl font-black text-orange-400">Chargily Pay</span>
                        <span className="bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 text-[10px] font-bold px-2 py-0.5 rounded-full flex items-center gap-1">
                          <CheckCircle2 size={12} /> نشط ومفعل
                        </span>
                      </div>
                      <p className="text-xs text-gray-400">بوابة الدفع الإلكتروني الجزائرية الرسمية</p>
                    </div>
                    <div className="bg-white/10 p-2.5 rounded-2xl backdrop-blur-md border border-white/10">
                      <CreditCard size={28} className="text-orange-400" />
                    </div>
                  </div>

                  <div className="bg-white/5 backdrop-blur-md rounded-2xl p-4 border border-white/10 mb-6 space-y-2">
                    <div className="flex items-center justify-between text-xs text-gray-300">
                      <span>البطاقات المدعومة:</span>
                      <span className="font-bold text-white">الذهبية (بريدي موب) + بطاقات CIB</span>
                    </div>
                    <div className="flex items-center justify-between text-xs text-gray-300">
                      <span>العملة المقتطعة:</span>
                      <span className="font-bold text-emerald-400">الدينار الجزائري (DZD)</span>
                    </div>
                    <div className="flex items-center justify-between text-xs text-gray-300">
                      <span>أمان المعاملات:</span>
                      <span className="font-bold text-white">تشفير SSL 256-bit معتمد</span>
                    </div>
                  </div>
                </div>

                <div className="space-y-3">
                  <div className="bg-gradient-to-r from-orange-500/20 to-red-500/20 p-3 rounded-xl border border-orange-500/30 text-xs text-orange-200">
                    💡 ادفع مشاويرك وباقات المزارات فورياً من رصيدك في الجزائر دون عناء صرف العملة للريال السعودي.
                  </div>
                  <button 
                    type="button"
                    onClick={() => setActiveTab('book')}
                    className="w-full bg-gradient-to-r from-orange-500 to-red-600 hover:from-orange-600 hover:to-red-700 text-white font-black py-3 rounded-xl transition text-sm shadow-md"
                  >
                    احجز وادفع الآن عبر Chargily
                  </button>
                </div>
              </div>

              {/* Cash on Delivery Card */}
              <div className="bg-white rounded-3xl p-7 shadow-sm border border-gray-100 flex flex-col justify-between">
                <div>
                  <div className="flex justify-between items-start mb-6">
                    <div>
                      <div className="flex items-center gap-2 mb-1">
                        <span className="text-xl font-black text-gray-800">الدفع نقداً عند الوصول</span>
                        <span className="bg-emerald-50 text-emerald-600 text-[10px] font-bold px-2 py-0.5 rounded-full flex items-center gap-1 border border-emerald-100">
                          <CheckCircle2 size={12} /> متاح دائماً
                        </span>
                      </div>
                      <p className="text-xs text-gray-500">السداد المباشر للسائق بعد إتمام المشوار</p>
                    </div>
                    <div className="bg-orange-50 p-2.5 rounded-2xl text-orange-600">
                      <Wallet size={28} />
                    </div>
                  </div>

                  <div className="bg-gray-50 rounded-2xl p-4 border border-gray-100 mb-6 space-y-2">
                    <div className="flex items-center justify-between text-xs text-gray-600">
                      <span>العملات المقبولة:</span>
                      <span className="font-bold text-gray-800">الدينار الجزائري أو الريال السعودي</span>
                    </div>
                    <div className="flex items-center justify-between text-xs text-gray-600">
                      <span>وقت الدفع:</span>
                      <span className="font-bold text-gray-800">عند وصولك لوجهتك بسلامة الله</span>
                    </div>
                    <div className="flex items-center justify-between text-xs text-gray-600">
                      <span>الإيصال:</span>
                      <span className="font-bold text-gray-800">تأكيد فوري داخل التطبيق</span>
                    </div>
                  </div>

                  <p className="text-xs text-gray-500 leading-relaxed">
                    يمكنك اختيار الدفع نقداً عند تأكيد أي رحلة أو باقة مزارات، ويتم تحصيل المبلغ المتفق عليه مباشرة دون أي رسوم إضافية.
                  </p>
                </div>

                <div className="mt-6">
                  <button 
                    type="button"
                    onClick={() => setActiveTab('book')}
                    className="w-full bg-gray-900 hover:bg-black text-white font-bold py-3 rounded-xl transition text-sm shadow-sm"
                  >
                    طلب رحلة بدفع نقدي
                  </button>
                </div>
              </div>
            </div>

            {/* Transactions Section */}
            <div className="bg-white rounded-3xl p-6 shadow-sm border border-gray-100">
              <h3 className="text-lg font-black text-gray-800 mb-4 flex items-center gap-2">
                <Clock size={20} className="text-orange-500" />
                سجل المدفوعات والمعاملات الأخيرة
              </h3>
              {pastTrips.filter(t => t.payment_status === 'paid' || t.payment_method).length === 0 ? (
                <div className="bg-gray-50 p-8 rounded-2xl text-center text-gray-400 font-bold text-sm">
                  لا توجد معاملات مدفوعة بعد
                </div>
              ) : (
                <div className="divide-y divide-gray-100">
                  {pastTrips.filter(t => t.payment_status === 'paid' || t.payment_method).map((trip) => (
                    <div key={trip.id} className="py-3.5 flex justify-between items-center flex-wrap gap-2">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-orange-50 text-orange-600 flex items-center justify-center font-bold">
                          {trip.payment_method === 'card' ? <CreditCard size={20} /> : <Wallet size={20} />}
                        </div>
                        <div>
                          <p className="font-bold text-sm text-gray-800">
                            مشوار: {trip.dropoff_address}
                          </p>
                          <p className="text-xs text-gray-400">
                            {trip.payment_method === 'card' ? 'بطاقة Chargily' : 'نقداً'} • {trip.created_at ? new Date(trip.created_at).toLocaleDateString('ar-DZ') : ''}
                          </p>
                        </div>
                      </div>
                      <div className="text-left">
                        <span className="font-black text-gray-800 text-sm block">{trip.total_amount} د.ج</span>
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${trip.payment_status === 'paid' ? 'bg-green-100 text-green-700' : 'bg-orange-100 text-orange-700'}`}>
                          {trip.payment_status === 'paid' ? 'مدفوع' : 'معلق'}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* View: Settings */}
        {activeTab === 'settings' && (
          <div className="space-y-6 max-w-4xl mx-auto pb-10">
            <div className="bg-white p-6 rounded-3xl shadow-sm border border-gray-100">
              <h2 className="text-2xl font-black text-gray-800 mb-1 flex items-center gap-2">
                <Settings className="text-orange-500" size={28} />
                الإعدادات والملف الشخصي
              </h2>
              <p className="text-gray-500 text-sm font-bold">
                إدارة تفضيلات حسابك، الإشعارات، والخصوصية
              </p>
            </div>

            {/* Profile Card */}
            <div className="bg-white rounded-3xl p-6 shadow-sm border border-gray-100 space-y-5">
              <div className="flex justify-between items-center">
                <h3 className="font-black text-gray-800 text-lg flex items-center gap-2">
                  <User size={20} className="text-orange-500" /> الملف الشخصي وبيانات المعتمر
                </h3>
                {!isEditingProfile && (
                  <button 
                    type="button"
                    onClick={() => {
                      setEditForm({
                        full_name: userName || '',
                        phone_number: userPhone || '',
                        email: userEmail || '',
                        hotel: pickup || 'فندق أبراج الكسوة'
                      });
                      setIsEditingProfile(true);
                    }}
                    className="flex items-center gap-1.5 bg-orange-50 hover:bg-orange-100 text-orange-600 font-bold px-4 py-2 rounded-xl text-xs transition border border-orange-200"
                  >
                    <Pencil size={14} /> تعديل البيانات
                  </button>
                )}
              </div>

              {!isEditingProfile ? (
                /* View Mode */
                <div className="space-y-4">
                  <div className="flex items-center gap-4 bg-gray-50 p-4 rounded-2xl border border-gray-100">
                    <div className="w-16 h-16 bg-gradient-to-br from-orange-400 to-red-500 text-white rounded-2xl flex items-center justify-center font-black text-2xl shadow-md shrink-0">
                      {userName ? userName[0].toUpperCase() : 'م'}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h4 className="font-black text-gray-900 text-lg">{userName || 'معتمر كريم'}</h4>
                        <span className="bg-green-100 text-green-700 text-[10px] font-bold px-2.5 py-0.5 rounded-full">حساب نشط</span>
                      </div>
                      <p className="text-xs font-bold text-gray-500 mt-0.5">معتمر / زائر في المشاعر المقدسة</p>
                    </div>
                  </div>

                  <div className="grid sm:grid-cols-3 gap-3">
                    <div className="bg-gray-50 p-3.5 rounded-2xl border border-gray-100">
                      <span className="text-[11px] font-bold text-gray-400 block mb-1 flex items-center gap-1">
                        <Phone size={12} className="text-orange-500" /> رقم الهاتف / واتساب
                      </span>
                      <span className="text-sm font-black text-gray-800" dir="ltr">
                        {userPhone || 'لم يُحدد بعد'}
                      </span>
                    </div>

                    <div className="bg-gray-50 p-3.5 rounded-2xl border border-gray-100">
                      <span className="text-[11px] font-bold text-gray-400 block mb-1 flex items-center gap-1">
                        <Mail size={12} className="text-orange-500" /> البريد الإلكتروني
                      </span>
                      <span className="text-sm font-black text-gray-800 truncate block">
                        {userEmail || 'اختياري'}
                      </span>
                    </div>

                    <div className="bg-gray-50 p-3.5 rounded-2xl border border-gray-100">
                      <span className="text-[11px] font-bold text-gray-400 block mb-1 flex items-center gap-1">
                        <Building size={12} className="text-orange-500" /> الفندق المعتاد للانطلاق
                      </span>
                      <span className="text-sm font-black text-gray-800 truncate block">
                        {pickup || 'فندق أبراج الكسوة'}
                      </span>
                    </div>
                  </div>
                </div>
              ) : (
                /* Edit Mode */
                <form onSubmit={handleSaveProfile} className="space-y-4 bg-orange-50/40 p-5 rounded-2xl border border-orange-100">
                  <div className="grid sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-bold text-gray-700 mb-1.5">
                        الاسم الكامل للمعتمر <span className="text-red-500">*</span>
                      </label>
                      <div className="relative">
                        <User size={16} className="absolute right-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
                        <input
                          type="text"
                          required
                          value={editForm.full_name}
                          onChange={(e) => setEditForm({ ...editForm, full_name: e.target.value })}
                          className="w-full bg-white border border-gray-200 rounded-xl pr-10 pl-4 py-2.5 text-sm font-bold text-gray-800 outline-none focus:border-orange-500 transition"
                          placeholder="مثال: محمد عبد الله"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-gray-700 mb-1.5">
                        رقم الهاتف / واتساب للتواصل <span className="text-red-500">*</span>
                      </label>
                      <div className="relative">
                        <Phone size={16} className="absolute right-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
                        <input
                          type="tel"
                          required
                          dir="ltr"
                          value={editForm.phone_number}
                          onChange={(e) => setEditForm({ ...editForm, phone_number: e.target.value })}
                          className="w-full bg-white border border-gray-200 rounded-xl pr-10 pl-4 py-2.5 text-sm font-bold text-gray-800 outline-none focus:border-orange-500 transition text-right"
                          placeholder="مثال: +213697953761 أو 05..."
                        />
                      </div>
                      <p className="text-[11px] text-gray-400 mt-1 font-bold">ضروري ليتواصل معك السائق فور قبول مشوارك</p>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-gray-700 mb-1.5">
                        البريد الإلكتروني (اختياري)
                      </label>
                      <div className="relative">
                        <Mail size={16} className="absolute right-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
                        <input
                          type="email"
                          value={editForm.email}
                          onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                          className="w-full bg-white border border-gray-200 rounded-xl pr-10 pl-4 py-2.5 text-sm font-bold text-gray-800 outline-none focus:border-orange-500 transition"
                          placeholder="example@mail.com"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-gray-700 mb-1.5">
                        فندق الإقامة الافتراضي في مكة / المدينة
                      </label>
                      <div className="relative">
                        <Building size={16} className="absolute right-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
                        <input
                          type="text"
                          value={editForm.hotel}
                          onChange={(e) => setEditForm({ ...editForm, hotel: e.target.value })}
                          className="w-full bg-white border border-gray-200 rounded-xl pr-10 pl-4 py-2.5 text-sm font-bold text-gray-800 outline-none focus:border-orange-500 transition"
                          placeholder="مثال: فندق أبراج الكسوة"
                        />
                      </div>
                      <p className="text-[11px] text-gray-400 mt-1 font-bold">سيظهر كنقطة انطلاق افتراضية عند طلب المشاوير</p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 pt-2 border-t border-orange-100">
                    <button
                      type="submit"
                      disabled={isSavingProfile}
                      className="bg-gradient-to-r from-red-600 to-orange-500 hover:from-red-700 hover:to-orange-600 text-white font-black px-6 py-2.5 rounded-xl text-sm transition shadow-md flex items-center gap-2 disabled:opacity-50"
                    >
                      <Save size={16} />
                      {isSavingProfile ? 'جاري الحفظ...' : 'حفظ التعديلات'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsEditingProfile(false)}
                      className="bg-white hover:bg-gray-100 text-gray-600 font-bold px-4 py-2.5 rounded-xl text-sm transition border border-gray-200 flex items-center gap-1.5"
                    >
                      <X size={16} /> إلغاء
                    </button>
                  </div>
                </form>
              )}
            </div>

            {/* Notifications & GPS Privacy Settings */}
            <div className="bg-white rounded-3xl p-6 shadow-sm border border-gray-100 space-y-4">
              <h3 className="font-black text-gray-800 text-lg flex items-center gap-2">
                <Bell size={20} className="text-orange-500" /> التنبيهات والخصوصية
              </h3>
              
              <div className="space-y-3">
                <div className="flex items-center justify-between p-4 bg-gray-50 rounded-2xl border border-gray-100">
                  <div>
                    <span className="font-bold text-sm text-gray-800 block">إشعارات الهاتف الفورية (Push)</span>
                    <span className="text-xs text-gray-500">تلقي عروض السائقين ووصول الكابتن فوراً في الخلفية</span>
                  </div>
                  <button 
                    type="button"
                    onClick={async () => {
                      const ok = await requestNotificationPermission();
                      toast.success(ok ? 'الإشعارات الفورية مفعلة وجاهزة! 🔔' : 'يرجى السماح بالإشعارات من إعدادات الهاتف');
                    }}
                    className="bg-orange-50 hover:bg-orange-100 text-orange-600 font-bold px-4 py-2 rounded-xl text-xs transition border border-orange-200"
                  >
                    تفعيل الإشعارات
                  </button>
                </div>

                <div className="flex items-start gap-3 p-4 bg-blue-50/70 rounded-2xl border border-blue-100 text-blue-900 text-xs">
                  <ShieldCheck size={20} className="text-blue-600 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-bold block mb-1">خصوصية التموقع (GPS):</span>
                    <span>لحماية خصوصيتك وتوفير شحن البطارية، منصة مزار لا تطلب ولا تفعّل التموقع عند فتح الموقع، وإنما تكتشف موقعك بدقة فقط بعد إتمام إنشاء طلبك لتوجيه السائقين إليك.</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Support and Contact */}
            <div className="bg-white rounded-3xl p-6 shadow-sm border border-gray-100 space-y-4">
              <h3 className="font-black text-gray-800 text-lg flex items-center gap-2">
                <MessageCircle size={20} className="text-orange-500" /> خدمة العملاء والدعم
              </h3>
              <p className="text-sm text-gray-500 font-bold">فريق مزار متواجد لخدمتكم والإجابة على أي استفسار حول مشاويركم وباقاتكم.</p>
              
              <div className="flex gap-3 flex-wrap">
                <a 
                  href="https://wa.me/213697953761" 
                  target="_blank" 
                  rel="noreferrer"
                  className="flex-1 bg-[#25D366] hover:bg-[#1da851] text-white font-bold py-3.5 px-6 rounded-2xl transition shadow-md flex items-center justify-center gap-2 text-sm min-w-[200px]"
                >
                  <MessageCircle size={18} />
                  <span>محادثة واتساب مباشرة مع الدعم</span>
                </a>
              </div>
            </div>

            {/* Sign Out Card */}
            <div className="bg-white rounded-3xl p-6 shadow-sm border border-gray-100 flex justify-between items-center flex-wrap gap-4">
              <div>
                <h4 className="font-black text-gray-800">تسجيل الخروج من الحساب</h4>
                <p className="text-xs text-gray-400 font-bold">يمكنك العودة في أي وقت بإدخال اسمك</p>
              </div>
              <button 
                type="button"
                onClick={onLogout}
                className="bg-red-50 hover:bg-red-100 text-red-600 font-bold px-6 py-3 rounded-2xl transition flex items-center gap-2 text-sm border border-red-100"
              >
                <LogOut size={18} /> تسجيل الخروج
              </button>
            </div>
          </div>
        )}

        {/* Mobile Bottom Navigation Bar */}
        <div className="md:hidden fixed bottom-0 left-0 right-0 bg-white border-t border-gray-100 flex justify-around p-2.5 z-50 shadow-[0_-10px_20px_rgba(0,0,0,0.05)]">
          <button 
            type="button"
            onClick={() => setActiveTab('book')} 
            className={`flex-1 py-1 flex flex-col items-center gap-1 rounded-xl transition ${activeTab === 'book' ? 'text-orange-600 font-black' : 'text-gray-400 font-bold'}`}
          >
            <Home size={22} />
            <span className="text-[11px]">حجز رحلة</span>
          </button>
          <button 
            type="button"
            onClick={() => { setActiveTab('history'); fetchPastTrips(); }} 
            className={`flex-1 py-1 flex flex-col items-center gap-1 rounded-xl transition relative ${activeTab === 'history' ? 'text-orange-600 font-black' : 'text-gray-400 font-bold'}`}
          >
            <Clock size={22} />
            <span className="text-[11px]">رحلاتي</span>
            {pastTrips.length > 0 && (
              <span className="absolute top-0 right-1/4 w-2 h-2 rounded-full bg-orange-500"></span>
            )}
          </button>
          <button 
            type="button"
            onClick={() => { setActiveTab('chats'); setChatRefreshKey((k) => k + 1); }} 
            className={`flex-1 py-1 flex flex-col items-center gap-1 rounded-xl transition relative ${activeTab === 'chats' ? 'text-orange-600 font-black' : 'text-gray-400 font-bold'}`}
          >
            <MessageCircle size={20} />
            <span className="text-[10px]">المحادثات</span>
            {unreadChatsCount > 0 && (
              <span className="absolute top-0 right-1/4 min-w-[16px] h-4 px-1 bg-red-600 text-white text-[9px] font-black rounded-full flex items-center justify-center">
                {unreadChatsCount}
              </span>
            )}
          </button>
          <button 
            type="button"
            onClick={() => setActiveTab('payment')} 
            className={`flex-1 py-1 flex flex-col items-center gap-1 rounded-xl transition ${activeTab === 'payment' ? 'text-orange-600 font-black' : 'text-gray-400 font-bold'}`}
          >
            <CreditCard size={20} />
            <span className="text-[10px]">الدفع</span>
          </button>
          <button 
            type="button"
            onClick={() => setActiveTab('settings')} 
            className={`flex-1 py-1 flex flex-col items-center gap-1 rounded-xl transition ${activeTab === 'settings' ? 'text-orange-600 font-black' : 'text-gray-400 font-bold'}`}
          >
            <Settings size={22} />
            <span className="text-[11px]">الإعدادات</span>
          </button>
        </div>
        
        <div className="mt-12">
          <Footer />
        </div>
      </main>

      {/* Post-Trip Driver Rating Modal */}
      {ratingModal && (
        <div className="fixed inset-0 z-[170] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4" dir="rtl">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 sm:p-8 shadow-2xl relative border border-orange-100">
            <button
              type="button"
              onClick={() => setRatingModal(null)}
              className="absolute top-4 left-4 p-2 text-gray-400 hover:text-gray-700 bg-gray-50 rounded-full"
            >
              <X size={18} />
            </button>

            <div className="text-center mb-6">
              <div className="w-16 h-16 bg-yellow-100 text-yellow-500 rounded-2xl flex items-center justify-center mx-auto mb-3 shadow-sm">
                <Star size={32} className="fill-yellow-400" />
              </div>
              <h3 className="text-2xl font-black text-gray-800">كيف كانت رحلتك؟</h3>
              <p className="text-xs font-bold text-gray-500 mt-1">
                قيّم تجربتك مع السائق {ratingModal.driverName} لمساعدتنا على تحسين الخدمة
              </p>
            </div>

            <form onSubmit={submitDriverRating} className="space-y-5">
              <div className="flex justify-center gap-2" dir="ltr">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    type="button"
                    onClick={() => setRatingValue(star)}
                    className="p-2 transition transform hover:scale-110"
                  >
                    <Star
                      size={34}
                      className={star <= ratingValue ? 'text-yellow-400 fill-yellow-400' : 'text-gray-300'}
                    />
                  </button>
                ))}
              </div>

              <textarea
                value={ratingComment}
                onChange={(e) => setRatingComment(e.target.value)}
                placeholder="اكتب ملاحظتك أو دعاءً للسائق (اختياري)..."
                className="w-full bg-gray-50 border border-gray-200 rounded-2xl p-3 text-sm font-bold outline-none focus:border-orange-500 resize-none h-24"
              />

              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => setRatingModal(null)}
                  className="w-1/3 bg-gray-100 text-gray-600 font-bold py-3.5 rounded-2xl hover:bg-gray-200 transition"
                >
                  تخطي
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingRating}
                  className="flex-1 bg-gradient-to-r from-orange-500 to-red-500 text-white font-black py-3.5 rounded-2xl shadow-lg hover:opacity-95 transition disabled:opacity-50"
                >
                  {isSubmittingRating ? 'جاري الإرسال...' : 'إرسال التقييم ⭐'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* In-App Chat Modal */}
      <RideChatModal
        isOpen={!!chatTarget}
        onClose={() => {
          setChatTarget(null);
          setChatRefreshKey((k) => k + 1);
        }}
        orderId={chatTarget?.orderId}
        orderIds={chatTarget?.orderIds}
        partnerKey={chatTarget?.partnerKey}
        currentUserId={propUserId || userId || localStorage.getItem('userId')}
        currentUserName={userName}
        currentUserRole="pilgrim"
        otherUserId={chatTarget?.otherUserId}
        otherUserName={chatTarget?.otherUserName || 'السائق'}
        tripSummary={chatTarget?.tripSummary || ''}
        onMessagesRead={() => setChatRefreshKey((k) => k + 1)}
      />
    </div>
  );
}
