import React, { useState, useEffect } from 'react';
import { Users, UserPlus, Settings, List as ListIcon, Check, X, Megaphone, Smartphone, Star, Search, Shield, Save, Percent, Send, MapPin, Wrench, Wallet } from 'lucide-react';
import toast from 'react-hot-toast';
import { supabase } from '../lib/supabase';
import Footer from './Footer';
import AdminLiveMap from './AdminLiveMap';
import { sendPushNotification } from '../lib/onesignal';
import { parseSarToDzd, dzdToSar } from '../lib/currency';

export default function AdminDashboard({ userName, userEmail, onOpenDiagnostics, onLogout, onGoHome }) {
  const [activeTab, setActiveTab] = useState('live_map');
  const [searchQuery, setSearchQuery] = useState('');
  const [settlements, setSettlements] = useState([]);
  const [settlementsTableMissing, setSettlementsTableMissing] = useState(false);
  
  const [users, setUsers] = useState([]);
  const [driverRequests, setDriverRequests] = useState([]);
  const [offers, setOffers] = useState([]);
  const [broadcastMessage, setBroadcastMessage] = useState({ title: '', message: '', targetRole: 'all' });
  const [isSendingBroadcast, setIsSendingBroadcast] = useState(false);
  
  const [settings, setSettings] = useState({
    exchange_rate: { sar_to_dzd: 35 },
    platform_commission: { percentage: 10 },
    social_popup: { is_active: false, title: "تابعنا على المنصات الاجتماعية!", description: "اشترك الآن ليصلك كل جديد عن عروض مزار.", link: "https://twitter.com", frequency: 'once', version: 1 },
    ad_popup: { is_active: true, title: "إعلان هام", description: "احجز باقتك الآن واحصل على خصم 10% بمناسبة الموسم!", image_url: "", frequency: 'always', version: 1 },
    whatsapp_notify: { is_active: false, api_key: "", phone: "", template: "طلب جديد من {customer_name}!\nالرحلة: من {pickup} إلى {dropoff}" }
  });
  
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchData();

    const handleResumeOrPush = () => {
      if (document.visibilityState === 'visible') {
        fetchData();
      }
    };

    document.addEventListener('visibilitychange', handleResumeOrPush);
    window.addEventListener('mazar:push-received', fetchData);

    return () => {
      document.removeEventListener('visibilitychange', handleResumeOrPush);
      window.removeEventListener('mazar:push-received', fetchData);
    };
  }, []);

  const fetchData = async () => {
    setLoading(true);
    try {
      // Fetch users
      const { data: usersData } = await supabase.from('users').select('*').order('created_at', { ascending: false });
      if (usersData) setUsers(usersData);

      // Fetch driver requests (status = pending)
      const { data: driversData } = await supabase.from('drivers').select('*, users(full_name, phone_number)').eq('status', 'pending');
      if (driversData) {
        setDriverRequests(driversData.map(d => ({
          id: d.id, name: d.users?.full_name, phone: d.users?.phone_number, vehicle: d.vehicle_type, status: d.status
        })));
      }

      // Fetch offers
      const { data: offersData } = await supabase.from('driver_offers').select('*, drivers(users(full_name))');
      // Fetch packages
      const { data: packagesData } = await supabase.from('driver_packages').select('*, drivers(users(full_name))');

      const combinedOffers = [];
      if (offersData) {
        combinedOffers.push(...offersData.map(o => ({
          id: o.id, type: 'offer', driverName: o.drivers?.users?.full_name, title: o.title, priceDZD: o.price_dzd, details: o.details, status: o.status
        })));
      }
      if (packagesData) {
        combinedOffers.push(...packagesData.map(p => ({
          id: p.id, type: 'package', driverName: p.drivers?.users?.full_name, title: p.title, priceDZD: p.price_dzd, details: p.details, status: p.status
        })));
      }
      setOffers(combinedOffers);

      // Fetch settings
      const { data: settingsData } = await supabase.from('admin_settings').select('*');
      if (settingsData && settingsData.length > 0) {
        const newSettings = { ...settings };
        settingsData.forEach(s => {
          if (s.key === 'exchange_rate') {
            const parsedRate = parseSarToDzd(s.value, 65);
            newSettings.exchange_rate = { sar_to_dzd: parsedRate, dzd_to_sar: parsedRate };
          } else if (newSettings[s.key]) {
            newSettings[s.key] = s.value;
          }
        });
        setSettings(newSettings);
      }

      // Fetch driver settlement requests
      const { data: settData, error: settErr } = await supabase
        .from('driver_settlements')
        .select('*, drivers(users(full_name, phone_number))')
        .order('created_at', { ascending: false });

      if (settErr) {
        if (settErr.code === '42P01' || settErr.message?.includes('driver_settlements')) {
          setSettlementsTableMissing(true);
        }
      } else if (settData) {
        setSettlementsTableMissing(false);
        setSettlements(settData);
      }
    } catch (error) {
      console.error('Error fetching data:', error);
    } finally {
      setLoading(false);
    }
  };

  const approveDriver = async (id) => {
    // Get driver user_id
    const { data: driverData } = await supabase.from('drivers').select('user_id').eq('id', id).maybeSingle();
    const { error } = await supabase.from('drivers').update({ status: 'approved' }).eq('id', id);
    if (!error) {
      setDriverRequests(prev => prev.filter(r => r.id !== id));
      toast.success('تمت الموافقة على السائق بنجاح');
      if (driverData?.user_id) {
        sendPushNotification({
          title: '🎉 تهانينا! تم اعتماد حسابك كسائق في مزار',
          message: 'تمت مراجعة بياناتك واعتماد حسابك ككابتن في مزار. يمكنك الآن استقبال المشاوير والطلبات!',
          targetUserId: driverData.user_id,
          targetUrl: '/'
        }).catch(console.error);
      }
    } else {
      toast.error('حدث خطأ');
    }
  };

  const handleSendBroadcast = async (e) => {
    e.preventDefault();
    if (!broadcastMessage.title || !broadcastMessage.message) {
      return toast.error('يرجى كتابة عنوان ونص الإشعار');
    }

    setIsSendingBroadcast(true);
    toast.loading('جاري إرسال الإشعار لجميع الأجهزة المستهدفة...', { id: 'broadcast' });
    try {
      const isAll = broadcastMessage.targetRole === 'all';
      const targetRole = isAll ? null : broadcastMessage.targetRole;
      await sendPushNotification({
        title: broadcastMessage.title,
        message: broadcastMessage.message,
        targetRole,
        broadcastAll: isAll,
        targetUrl: '/'
      });
      toast.success('تم إرسال الإشعار بنجاح إلى جميع الأجهزة المشتركة! 📲', { id: 'broadcast' });
      setBroadcastMessage({ title: '', message: '', targetRole: 'all' });
    } catch (err) {
      toast.error('فشل الإرسال: ' + err.message, { id: 'broadcast' });
    } finally {
      setIsSendingBroadcast(false);
    }
  };

  const rejectDriver = async (id) => {
    const { error } = await supabase.from('drivers').update({ status: 'rejected' }).eq('id', id);
    if (!error) {
      setDriverRequests(prev => prev.filter(r => r.id !== id));
      toast.error('تم رفض طلب السائق');
    }
  };

  const approveOffer = async (id, type) => {
    const table = type === 'package' ? 'driver_packages' : 'driver_offers';
    const { error } = await supabase.from(table).update({ status: 'approved' }).eq('id', id);
    if (!error) {
      setOffers(prev => prev.map(o => o.id === id ? { ...o, status: 'approved' } : o));
      toast.success('تمت الموافقة بنجاح');
    }
  };

  const rejectOffer = async (id, type) => {
    const table = type === 'package' ? 'driver_packages' : 'driver_offers';
    const { error } = await supabase.from(table).update({ status: 'rejected' }).eq('id', id);
    if (!error) {
      setOffers(prev => prev.map(o => o.id === id ? { ...o, status: 'rejected' } : o));
      toast.error('تم الرفض');
    }
  };

  const saveSettings = async (key) => {
    let value = settings[key];
    if (key === 'exchange_rate') {
      const rate = Number(value?.sar_to_dzd) || 65;
      value = { sar_to_dzd: rate, dzd_to_sar: rate };
    }
    
    // Check if it exists
    const { data } = await supabase.from('admin_settings').select('id').eq('key', key).maybeSingle();
    
    if (data) {
      await supabase.from('admin_settings').update({ value }).eq('key', key);
    } else {
      await supabase.from('admin_settings').insert([{ key, value }]);
    }
    toast.success('تم حفظ الإعدادات بنجاح');
  };

  const handleSettlementDecision = async (item, nextStatus) => {
    const { error } = await supabase
      .from('driver_settlements')
      .update({ status: nextStatus, processed_at: new Date().toISOString() })
      .eq('id', item.id);

    if (error) {
      return toast.error('تعذر تحديث حالة التسوية: ' + error.message);
    }

    setSettlements((prev) => prev.map((s) => (s.id === item.id ? { ...s, status: nextStatus } : s)));
    toast.success(nextStatus === 'approved' ? 'تمت الموافقة على التسوية ✅' : 'تم رفض طلب التسوية');

    if (item.user_id) {
      sendPushNotification({
        title: nextStatus === 'approved' ? '✅ تمت تسوية طلبك المالي' : '❌ تحديث حول طلب التسوية',
        message:
          nextStatus === 'approved'
            ? `وافقت الإدارة على طلب تسوية الرصيد (${item.amount_dzd} د.ج) عبر ${item.ccp_number}.`
            : `تم رفض طلب تسوية الرصيد (${item.amount_dzd} د.ج). تواصل مع الإدارة لمزيد من التفاصيل.`,
        targetUserId: item.user_id,
        targetUrl: '/',
      }).catch(() => {});
    }
  };

  const toggleSetting = (key) => {
    setSettings(prev => {
      const updated = { ...prev, [key]: { ...prev[key], is_active: !prev[key].is_active } };
      // Save to DB immediately
      supabase.from('admin_settings').update({ value: updated[key] }).eq('key', key).then(() => {
        toast.success(updated[key].is_active ? 'تم التفعيل' : 'تم الإيقاف');
      });
      return updated;
    });
  };

  const resetCounter = (key) => {
    setSettings(prev => {
      const currentVersion = prev[key].version || 1;
      const updated = { ...prev, [key]: { ...prev[key], version: currentVersion + 1 } };
      supabase.from('admin_settings').update({ value: updated[key] }).eq('key', key).then(() => {
        toast.success('تم تصفير العداد! ستظهر النافذة للجميع مجدداً.');
      });
      return updated;
    });
  };

  const handleSettingChange = (key, field, val) => {
    setSettings(prev => ({
      ...prev,
      [key]: {
        ...prev[key],
        [field]: val
      }
    }));
  };

  return (
    <div className="flex min-h-screen bg-gray-50 font-sans text-gray-900" dir="rtl">
      {/* Sidebar */}
      <aside className="w-64 bg-slate-900 text-white p-6 flex flex-col hidden md:flex shadow-xl z-20 h-screen sticky top-0">
        <div className="flex items-center gap-3 mb-10 cursor-pointer hover:opacity-80 transition" onClick={onGoHome}>
          <img src="/logo-app.png" alt="إدارة مزار" className="w-10 h-10 rounded-xl shadow-md object-cover" />
          <span className="text-2xl font-black">الإدارة المركزية</span>
        </div>

        <nav className="flex-1 space-y-2">
          <button 
            onClick={() => setActiveTab('live_map')}
            className={`w-full flex items-center gap-3 p-3 rounded-xl font-bold transition ${activeTab === 'live_map' ? 'bg-orange-500 text-white' : 'text-slate-400 hover:bg-slate-800'}`}
          >
            <MapPin size={20} /> تتبع الرحلات مباشر
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse mr-auto"></span>
          </button>
          <button 
            onClick={() => setActiveTab('users')}
            className={`w-full flex items-center gap-3 p-3 rounded-xl font-bold transition ${activeTab === 'users' ? 'bg-orange-500 text-white' : 'text-slate-400 hover:bg-slate-800'}`}
          >
            <Users size={20} /> المسجلون
          </button>
          <button 
            onClick={() => setActiveTab('drivers')}
            className={`w-full flex items-center gap-3 p-3 rounded-xl font-bold transition ${activeTab === 'drivers' ? 'bg-orange-500 text-white' : 'text-slate-400 hover:bg-slate-800'}`}
          >
            <UserPlus size={20} /> طلبات السائقين
            {driverRequests.length > 0 && <span className="bg-red-500 text-white text-xs px-2 py-1 rounded-full mr-auto">{driverRequests.length}</span>}
          </button>
          <button 
            onClick={() => setActiveTab('offers')}
            className={`w-full flex items-center gap-3 p-3 rounded-xl font-bold transition ${activeTab === 'offers' ? 'bg-orange-500 text-white' : 'text-slate-400 hover:bg-slate-800'}`}
          >
            <ListIcon size={20} /> عروض السائقين
            {offers.length > 0 && <span className="bg-red-500 text-white text-xs px-2 py-1 rounded-full mr-auto">{offers.length}</span>}
          </button>
          <button 
            onClick={() => setActiveTab('settlements')}
            className={`w-full flex items-center gap-3 p-3 rounded-xl font-bold transition ${activeTab === 'settlements' ? 'bg-orange-500 text-white' : 'text-slate-400 hover:bg-slate-800'}`}
          >
            <Wallet size={20} /> التسويات المالية
            {settlements.filter(s => s.status === 'pending').length > 0 && (
              <span className="bg-red-500 text-white text-xs px-2 py-1 rounded-full mr-auto">
                {settlements.filter(s => s.status === 'pending').length}
              </span>
            )}
          </button>
          <button 
            onClick={() => setActiveTab('settings')}
            className={`w-full flex items-center gap-3 p-3 rounded-xl font-bold transition ${activeTab === 'settings' ? 'bg-orange-500 text-white' : 'text-slate-400 hover:bg-slate-800'}`}
          >
            <Settings size={20} /> الإعدادات والنوافذ
          </button>
          <button 
            onClick={() => setActiveTab('broadcast')}
            className={`w-full flex items-center gap-3 p-3 rounded-xl font-bold transition ${activeTab === 'broadcast' ? 'bg-orange-500 text-white' : 'text-slate-400 hover:bg-slate-800'}`}
          >
            <Megaphone size={20} /> بث الإشعارات
          </button>
        </nav>

        <div className="pt-6 border-t border-slate-700 mt-auto">
          <div className="flex items-center gap-3 mb-4 p-2">
            <div className="w-10 h-10 bg-slate-700 rounded-full flex items-center justify-center text-slate-300">
              <Shield size={20} />
            </div>
            <div>
              <p className="font-bold text-sm truncate w-32">{userName}</p>
              <p className="text-xs text-orange-400 font-bold">مدير النظام</p>
            </div>
          </div>
          {userEmail === 'madaniameur26@gmail.com' && onOpenDiagnostics && (
            <button
              onClick={onOpenDiagnostics}
              className="w-full flex items-center justify-center gap-2 p-2.5 mb-2 bg-emerald-900/40 hover:bg-emerald-800/60 text-emerald-300 border border-emerald-500/30 rounded-xl font-bold text-xs transition"
            >
              <Wrench size={16} /> تشخيص الإشعارات (للمطور)
            </button>
          )}
          <button onClick={onLogout} className="w-full flex items-center justify-center gap-3 p-3 bg-slate-800 hover:bg-red-600 text-white rounded-xl font-bold transition">
            تسجيل الخروج
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 p-4 md:p-10 h-screen overflow-y-auto bg-slate-50">
        {/* Mobile Header */}
        <div className="flex justify-between items-center mb-8 bg-white p-4 rounded-3xl shadow-sm border border-gray-100 md:hidden">
           <span className="text-xl font-black text-slate-800 flex items-center gap-2">
             <img src="/logo-circle.png" alt="مزار" className="w-8 h-8 rounded-full shadow-sm object-cover" />
             الإدارة
           </span>
           <button onClick={onLogout} className="text-slate-500"><X size={24} /></button>
        </div>

        <div className="mb-10">
          <h1 className="text-3xl font-black text-slate-900 mb-2">
            {activeTab === 'live_map' && 'خريطة تتبع الرحلات المباشرة 🗺️'}
            {activeTab === 'users' && 'المسجلون في المنصة'}
            {activeTab === 'drivers' && 'مراجعة طلبات انضمام السائقين'}
            {activeTab === 'offers' && 'مراجعة عروض السائقين'}
            {activeTab === 'settlements' && 'إدارة طلبات تسوية السائقين 💰'}
            {activeTab === 'settings' && 'إعدادات النوافذ المنبثقة والإعلانات'}
            {activeTab === 'broadcast' && 'بث إشعارات عامة فورية (OneSignal Push)'}
          </h1>
          <p className="text-slate-500">مرحباً بك في لوحة تحكم الإدارة المركزية لمزار.</p>
        </div>

        {/* Live Map Tab */}
        {activeTab === 'live_map' && <AdminLiveMap />}

        {/* Users Tab */}
        {activeTab === 'users' && (
          <div className="bg-white rounded-3xl shadow-sm border border-gray-100 overflow-hidden">
            <div className="p-6 border-b border-gray-100 flex justify-between items-center flex-wrap gap-3">
              <h2 className="font-bold text-lg">قائمة المستخدمين</h2>
              <div className="relative">
                <Search size={18} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="بحث بالاسم أو الهاتف..."
                  className="pl-4 pr-10 py-2 bg-slate-50 border border-gray-200 rounded-lg text-sm focus:outline-none focus:border-orange-500"
                />
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-right">
                <thead className="bg-slate-50 text-slate-500 text-sm">
                  <tr>
                    <th className="p-4 font-bold">الاسم</th>
                    <th className="p-4 font-bold">رقم الهاتف</th>
                    <th className="p-4 font-bold">الدور</th>
                    <th className="p-4 font-bold">تاريخ التسجيل</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {users
                    .filter((u) => {
                      const q = searchQuery.trim().toLowerCase();
                      if (!q) return true;
                      return (u.full_name || '').toLowerCase().includes(q) || (u.phone_number || '').includes(q);
                    })
                    .map(user => (
                    <tr key={user.id} className="hover:bg-slate-50 transition">
                      <td className="p-4 font-bold text-slate-800">{user.full_name}</td>
                      <td className="p-4 text-slate-600" dir="ltr">{user.phone_number}</td>
                      <td className="p-4">
                        <span className={`px-3 py-1 rounded-full text-xs font-bold ${user.role === 'admin' ? 'bg-purple-100 text-purple-600' : user.role === 'driver' ? 'bg-orange-100 text-orange-600' : 'bg-blue-100 text-blue-600'}`}>
                          {user.role === 'admin' ? 'مدير' : user.role === 'driver' ? 'سائق' : 'معتمر'}
                        </span>
                      </td>
                      <td className="p-4 text-slate-500 text-sm">{new Date(user.created_at).toLocaleDateString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Drivers Tab */}
        {activeTab === 'drivers' && (
          <div className="space-y-6">
            {driverRequests.length === 0 ? (
              <div className="text-center p-12 bg-white rounded-3xl border border-dashed border-gray-300">
                <UserPlus size={48} className="mx-auto text-gray-300 mb-4" />
                <p className="text-gray-500 text-lg">لا توجد طلبات انضمام جديدة حالياً.</p>
              </div>
            ) : (
              driverRequests.map(req => (
                <div key={req.id} className="bg-white p-6 rounded-3xl shadow-sm border border-gray-100 flex flex-col md:flex-row justify-between items-center gap-6">
                  <div className="flex items-center gap-4">
                    <div className="w-16 h-16 bg-orange-100 text-orange-600 rounded-2xl flex items-center justify-center">
                      <UserPlus size={32} />
                    </div>
                    <div>
                      <h3 className="text-xl font-black text-slate-800">{req.name}</h3>
                      <p className="text-slate-500 flex gap-4 mt-1 text-sm">
                        <span dir="ltr">{req.phone}</span>
                        <span>•</span>
                        <span>{req.vehicle}</span>
                      </p>
                    </div>
                  </div>
                  <div className="flex gap-3 w-full md:w-auto">
                    <button onClick={() => rejectDriver(req.id)} className="flex-1 md:flex-none px-6 py-3 bg-slate-100 hover:bg-red-100 hover:text-red-600 text-slate-600 rounded-xl font-bold transition flex items-center justify-center gap-2">
                      <X size={20} /> رفض
                    </button>
                    <button onClick={() => approveDriver(req.id)} className="flex-1 md:flex-none px-6 py-3 bg-slate-900 hover:bg-orange-500 text-white rounded-xl font-bold transition flex items-center justify-center gap-2">
                      <Check size={20} /> قبول السائق
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {/* Offers Tab */}
        {activeTab === 'offers' && (
          <div className="space-y-6">
            {offers.length === 0 ? (
              <div className="text-center p-12 bg-white rounded-3xl border border-dashed border-gray-300">
                <ListIcon size={48} className="mx-auto text-gray-300 mb-4" />
                <p className="text-gray-500 text-lg">لا توجد عروض جديدة للمراجعة.</p>
              </div>
            ) : (
              offers.map(offer => (
                <div key={offer.id} className="bg-white p-6 rounded-3xl shadow-sm border border-gray-100 flex flex-col md:flex-row justify-between items-center gap-6 relative overflow-hidden">
                  <div className="absolute top-0 right-0 w-2 h-full bg-orange-400"></div>
                  <div className="flex-1 pr-4">
                    <div className="flex items-center gap-3 mb-2">
                      <span className="bg-slate-100 text-slate-600 px-3 py-1 rounded-lg text-xs font-bold">سائق: {offer.driverName}</span>
                      {offer.type === 'package' && <span className="bg-purple-100 text-purple-600 px-3 py-1 rounded-lg text-xs font-bold">باقة مزارات</span>}
                      {offer.type === 'offer' && <span className="bg-blue-100 text-blue-600 px-3 py-1 rounded-lg text-xs font-bold">عرض توصيل</span>}
                    </div>
                    <h3 className="text-xl font-black text-slate-800 mb-2">{offer.title}</h3>
                    <p className="text-slate-500 text-sm mb-4">{offer.details}</p>
                    <div className="text-2xl font-black text-transparent bg-clip-text bg-gradient-to-r from-red-600 to-orange-500">
                      {offer.priceDZD} د.ج <span className="text-sm font-bold text-slate-400">({dzdToSar(offer.priceDZD, settings.exchange_rate?.sar_to_dzd || 65)} ريال)</span>
                    </div>
                  </div>
                  <div className="flex gap-3 w-full md:w-auto">
                    {offer.status === 'pending' ? (
                      <>
                        <button onClick={() => rejectOffer(offer.id, offer.type)} className="flex-1 md:flex-none p-4 bg-slate-100 hover:bg-red-100 hover:text-red-600 text-slate-600 rounded-2xl font-bold transition">
                          <X size={24} />
                        </button>
                        <button onClick={() => approveOffer(offer.id, offer.type)} className="flex-1 md:flex-none px-8 py-4 bg-gradient-to-r from-green-500 to-emerald-600 text-white rounded-2xl font-bold transition shadow-[0_10px_20px_rgba(34,197,94,0.3)] hover:shadow-[0_15px_30px_rgba(34,197,94,0.4)] hover:-translate-y-1 flex items-center justify-center gap-2">
                          <Check size={24} /> اعتماد 
                        </button>
                      </>
                    ) : (
                      <span className={`px-4 py-2 rounded-xl font-bold ${offer.status === 'approved' ? 'bg-green-100 text-green-600' : 'bg-red-100 text-red-600'}`}>
                        {offer.status === 'approved' ? 'تم الاعتماد' : 'مرفوض'}
                      </span>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {/* Settlements Tab */}
        {activeTab === 'settlements' && (
          <div className="space-y-6">
            {settlementsTableMissing ? (
              <div className="bg-amber-50 border border-amber-200 rounded-3xl p-8 text-center text-amber-900 font-bold">
                جدول التسويات (`driver_settlements`) غير مفعّل بعد في Supabase. يرجى تشغيل ملف `supabase_upgrade_v2.sql` في SQL Editor.
              </div>
            ) : settlements.length === 0 ? (
              <div className="text-center p-12 bg-white rounded-3xl border border-dashed border-gray-300">
                <Wallet size={48} className="mx-auto text-gray-300 mb-4" />
                <p className="text-gray-500 text-lg">لا توجد طلبات تسوية مالية حالياً.</p>
              </div>
            ) : (
              settlements.map((item) => (
                <div key={item.id} className="bg-white p-6 rounded-3xl shadow-sm border border-gray-100 flex flex-col md:flex-row justify-between items-center gap-6">
                  <div>
                    <div className="flex items-center gap-2 mb-1.5 flex-wrap">
                      <span className="font-black text-lg text-slate-800">{item.drivers?.users?.full_name || 'سائق مزار'}</span>
                      <span className="text-xs bg-slate-100 text-slate-600 px-2.5 py-1 rounded-full font-bold" dir="ltr">
                        {item.drivers?.users?.phone_number || ''}
                      </span>
                    </div>
                    <p className="text-sm font-bold text-slate-600">حساب CCP / RIP: <span dir="ltr" className="font-mono">{item.ccp_number}</span></p>
                    {item.notes && <p className="text-xs text-slate-500 mt-1">ملاحظات: {item.notes}</p>}
                    <p className="text-xl font-black text-orange-600 mt-2">{item.amount_dzd} د.ج</p>
                  </div>

                  <div className="flex items-center gap-3 w-full md:w-auto">
                    {item.status === 'pending' ? (
                      <>
                        <button
                          onClick={() => handleSettlementDecision(item, 'rejected')}
                          className="flex-1 md:flex-none px-5 py-3 bg-slate-100 hover:bg-red-100 hover:text-red-600 text-slate-600 rounded-xl font-bold transition flex items-center justify-center gap-1.5"
                        >
                          <X size={18} /> رفض
                        </button>
                        <button
                          onClick={() => handleSettlementDecision(item, 'approved')}
                          className="flex-1 md:flex-none px-6 py-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold transition flex items-center justify-center gap-1.5 shadow-sm"
                        >
                          <Check size={18} /> اعتماد التسوية
                        </button>
                      </>
                    ) : (
                      <span className={`px-4 py-2 rounded-xl font-bold text-sm ${item.status === 'approved' ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}`}>
                        {item.status === 'approved' ? 'تمت التسوية ✅' : 'مرفوض'}
                      </span>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {/* Settings Tab */}
        {activeTab === 'settings' && (
          <div className="space-y-8">
            
            {/* Exchange Rate Setting */}
            <div className="bg-white p-8 rounded-3xl shadow-sm border border-gray-100">
              <h3 className="text-xl font-black text-slate-800 mb-4 flex items-center gap-2">
                <span className="bg-green-100 text-green-600 p-2 rounded-xl"><Star size={20} /></span>
                سعر صرف الريال مقابل الدينار
              </h3>
              <div className="flex items-end gap-4 max-w-md">
                <div className="flex-1">
                  <label className="block text-sm font-bold text-gray-500 mb-2">1 ريال سعودي يساوي (بالدينار)</label>
                  <input 
                    type="number" 
                    step="0.01"
                    value={settings.exchange_rate?.sar_to_dzd || 35} 
                    onChange={e => handleSettingChange('exchange_rate', 'sar_to_dzd', parseFloat(e.target.value))}
                    className="w-full bg-slate-50 border border-gray-200 rounded-xl px-4 py-3 outline-none focus:border-orange-500 font-bold" 
                  />
                </div>
                <button onClick={() => saveSettings('exchange_rate')} className="bg-slate-900 text-white px-6 py-3 rounded-xl font-bold hover:bg-orange-500 transition flex items-center gap-2">
                  <Save size={20} /> حفظ
                </button>
              </div>
            </div>

            <div className="grid md:grid-cols-2 gap-8">
              {/* Platform Commission Setting */}
              <div className="bg-white p-8 rounded-3xl shadow-sm border border-gray-100 relative overflow-hidden group md:col-span-2">
                <div className="absolute -left-10 -top-10 w-44 h-44 bg-gradient-to-br from-amber-400 to-orange-500 rounded-full opacity-10 group-hover:scale-150 transition-transform duration-500"></div>
                
                <div className="flex justify-between items-start mb-4 relative z-10">
                  <div className="w-16 h-16 bg-gradient-to-br from-orange-500 to-red-600 text-white rounded-2xl flex items-center justify-center shadow-lg shadow-orange-500/20">
                    <Percent size={32} />
                  </div>
                  <span className="bg-orange-100 text-orange-700 font-black text-sm px-4 py-2 rounded-xl">
                    النسبة الحالية: {settings.platform_commission?.percentage || 10}%
                  </span>
                </div>
                
                <h3 className="text-2xl font-black text-slate-800 mb-2 relative z-10">نسبة عمولة المنصة من السائقين (Platform Commission)</h3>
                <p className="text-slate-500 leading-relaxed relative z-10 mb-6">
                  حدد النسبة المئوية المقتطعة كعمولة للمنصة من إجمالي رحلات السائقين (سواء المقبوضة نقداً عند الوصول أو المدفوعة إلكترونياً عبر شارجيلي). يتم احتساب هذه النسبة وتطبيقها فورياً على محافظ السائقين.
                </p>

                <div className="grid sm:grid-cols-3 gap-6 items-end relative z-10">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-bold text-gray-500 mb-2">النسبة المئوية للعمولة (%)</label>
                    <div className="relative">
                      <input 
                        type="number" 
                        min="0" 
                        max="100" 
                        step="1"
                        value={settings.platform_commission?.percentage ?? 10} 
                        onChange={e => handleSettingChange('platform_commission', 'percentage', Number(e.target.value))} 
                        className="w-full bg-slate-50 border-2 border-gray-200 rounded-xl px-4 py-3 text-2xl font-black text-gray-800 outline-none focus:border-orange-500 pr-12 transition"
                        placeholder="10"
                      />
                      <span className="absolute left-4 top-1/2 -translate-y-1/2 text-xl font-black text-gray-400">%</span>
                    </div>
                    <div className="flex gap-2 mt-3">
                      {[5, 10, 15, 20].map(pct => (
                        <button
                          key={pct}
                          type="button"
                          onClick={() => handleSettingChange('platform_commission', 'percentage', pct)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-black transition ${settings.platform_commission?.percentage === pct ? 'bg-orange-600 text-white shadow-sm' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}
                        >
                          {pct}%
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <button 
                      onClick={() => saveSettings('platform_commission')} 
                      className="w-full bg-gradient-to-r from-red-600 to-orange-500 hover:from-red-700 hover:to-orange-600 text-white font-black py-4 rounded-xl shadow-lg shadow-orange-500/20 hover:shadow-xl transition flex justify-center items-center gap-2"
                    >
                      <Save size={20} /> حفظ نسبة العمولة
                    </button>
                  </div>
                </div>
              </div>

              {/* Social Popup Setting */}
              <div className="bg-white p-8 rounded-3xl shadow-sm border border-gray-100 relative overflow-hidden group">
                <div className="absolute -right-10 -top-10 w-40 h-40 bg-gradient-to-br from-blue-400 to-purple-500 rounded-full opacity-10 group-hover:scale-150 transition-transform duration-500"></div>
                
                <div className="flex justify-between items-start mb-6 relative z-10">
                  <div className="w-16 h-16 bg-blue-50 text-blue-500 rounded-2xl flex items-center justify-center">
                    <Smartphone size={32} />
                  </div>
                  <button 
                    onClick={() => toggleSetting('social_popup')}
                    className={`w-14 h-8 rounded-full flex items-center p-1 transition-colors duration-300 ${settings.social_popup.is_active ? 'bg-green-500' : 'bg-gray-200'}`}
                  >
                    <div className={`w-6 h-6 bg-white rounded-full shadow-md transform transition-transform duration-300 ${settings.social_popup.is_active ? '-translate-x-6' : 'translate-x-0'}`}></div>
                  </button>
                </div>
                
                <h3 className="text-2xl font-black text-slate-800 mb-3 relative z-10">نافذة التواصل الاجتماعي</h3>
                <p className="text-slate-500 leading-relaxed relative z-10 mb-6">
                  تفعيل نافذة عصرية متحركة (Animation) تظهر للمستخدمين للحث على الاشتراك في صفحات مزار.
                </p>

                <div className="space-y-4 relative z-10">
                  <div>
                    <label className="block text-xs font-bold text-gray-500 mb-1">عنوان النافذة</label>
                    <input type="text" value={settings.social_popup.title} onChange={e => handleSettingChange('social_popup', 'title', e.target.value)} className="w-full bg-slate-50 border border-gray-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-blue-500" />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-gray-500 mb-1">النص الوصفي</label>
                    <textarea value={settings.social_popup.description} onChange={e => handleSettingChange('social_popup', 'description', e.target.value)} className="w-full bg-slate-50 border border-gray-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-blue-500 resize-none h-16"></textarea>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-gray-500 mb-1">رابط الصفحة (Link)</label>
                    <input type="text" value={settings.social_popup.link} onChange={e => handleSettingChange('social_popup', 'link', e.target.value)} className="w-full bg-slate-50 border border-gray-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-blue-500" dir="ltr" />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-gray-500 mb-1">تكرار الظهور</label>
                    <select value={settings.social_popup.frequency || 'once'} onChange={e => handleSettingChange('social_popup', 'frequency', e.target.value)} className="w-full bg-slate-50 border border-gray-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-blue-500">
                      <option value="once">مرة واحدة فقط لكل مستخدم</option>
                      <option value="always">في كل مرة يفتح فيها التطبيق</option>
                    </select>
                  </div>
                  <div className="flex gap-2">
                    <button onClick={() => saveSettings('social_popup')} className="flex-1 bg-blue-50 text-blue-600 font-bold py-2 rounded-lg hover:bg-blue-100 transition flex justify-center items-center gap-2">
                      <Save size={18} /> حفظ
                    </button>
                    <button onClick={() => resetCounter('social_popup')} className="flex-1 bg-purple-50 text-purple-600 font-bold py-2 rounded-lg hover:bg-purple-100 transition flex justify-center items-center gap-2">
                      تصفير العداد
                    </button>
                  </div>
                </div>
                
              </div>

              {/* Ad Popup Setting */}
              <div className="bg-white p-8 rounded-3xl shadow-sm border border-gray-100 relative overflow-hidden group">
                <div className="absolute -right-10 -top-10 w-40 h-40 bg-gradient-to-br from-orange-400 to-red-500 rounded-full opacity-10 group-hover:scale-150 transition-transform duration-500"></div>
                
                <div className="flex justify-between items-start mb-6 relative z-10">
                  <div className="w-16 h-16 bg-orange-50 text-orange-500 rounded-2xl flex items-center justify-center">
                    <Megaphone size={32} />
                  </div>
                  <button 
                    onClick={() => toggleSetting('ad_popup')}
                    className={`w-14 h-8 rounded-full flex items-center p-1 transition-colors duration-300 ${settings.ad_popup.is_active ? 'bg-green-500' : 'bg-gray-200'}`}
                  >
                    <div className={`w-6 h-6 bg-white rounded-full shadow-md transform transition-transform duration-300 ${settings.ad_popup.is_active ? '-translate-x-6' : 'translate-x-0'}`}></div>
                  </button>
                </div>
                
                <h3 className="text-2xl font-black text-slate-800 mb-3 relative z-10">نافذة الإعلانات الترويجية</h3>
                <p className="text-slate-500 leading-relaxed relative z-10 mb-6">
                  تفعيل ظهور نوافذ الإعلانات الترويجية للمنصة أو لشركاء مزار في واجهة المعتمرين.
                </p>

                <div className="space-y-4 relative z-10">
                  <div>
                    <label className="block text-xs font-bold text-gray-500 mb-1">عنوان الإعلان</label>
                    <input type="text" value={settings.ad_popup.title} onChange={e => handleSettingChange('ad_popup', 'title', e.target.value)} className="w-full bg-slate-50 border border-gray-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-orange-500" />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-gray-500 mb-1">تفاصيل الإعلان</label>
                    <textarea value={settings.ad_popup.description} onChange={e => handleSettingChange('ad_popup', 'description', e.target.value)} className="w-full bg-slate-50 border border-gray-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-orange-500 resize-none h-16"></textarea>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-gray-500 mb-1">رابط الصورة (اختياري)</label>
                    <input type="text" value={settings.ad_popup.image_url} onChange={e => handleSettingChange('ad_popup', 'image_url', e.target.value)} className="w-full bg-slate-50 border border-gray-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-orange-500" dir="ltr" placeholder="https://..." />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-gray-500 mb-1">تكرار الظهور</label>
                    <select value={settings.ad_popup.frequency || 'always'} onChange={e => handleSettingChange('ad_popup', 'frequency', e.target.value)} className="w-full bg-slate-50 border border-gray-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-orange-500">
                      <option value="once">مرة واحدة فقط لكل مستخدم</option>
                      <option value="always">في كل مرة يفتح فيها التطبيق</option>
                    </select>
                  </div>
                  <div className="flex gap-2">
                    <button onClick={() => saveSettings('ad_popup')} className="flex-1 bg-orange-50 text-orange-600 font-bold py-2 rounded-lg hover:bg-orange-100 transition flex justify-center items-center gap-2">
                      <Save size={18} /> حفظ الإعلان
                    </button>
                    <button onClick={() => resetCounter('ad_popup')} className="flex-1 bg-red-50 text-red-600 font-bold py-2 rounded-lg hover:bg-red-100 transition flex justify-center items-center gap-2">
                      تصفير العداد
                    </button>
                  </div>
                </div>
                
              </div>
              
              {/* WhatsApp Notify Setting */}
              <div className="bg-white p-8 rounded-3xl shadow-sm border border-gray-100 relative overflow-hidden group md:col-span-2">
                <div className="absolute -left-10 -top-10 w-40 h-40 bg-gradient-to-br from-green-400 to-emerald-500 rounded-full opacity-10 group-hover:scale-150 transition-transform duration-500"></div>
                
                <div className="flex justify-between items-start mb-6 relative z-10">
                  <div className="w-16 h-16 bg-green-50 text-green-500 rounded-2xl flex items-center justify-center">
                    <Smartphone size={32} />
                  </div>
                  <button 
                    onClick={() => toggleSetting('whatsapp_notify')}
                    className={`w-14 h-8 rounded-full flex items-center p-1 transition-colors duration-300 ${settings.whatsapp_notify?.is_active ? 'bg-green-500' : 'bg-gray-200'}`}
                  >
                    <div className={`w-6 h-6 bg-white rounded-full shadow-md transform transition-transform duration-300 ${settings.whatsapp_notify?.is_active ? '-translate-x-6' : 'translate-x-0'}`}></div>
                  </button>
                </div>
                
                <h3 className="text-2xl font-black text-slate-800 mb-3 relative z-10">إشعارات الواتساب (CallMeBot المجانية)</h3>
                <p className="text-slate-500 leading-relaxed relative z-10 mb-6">
                  تفعيل إرسال إشعارات للإدارة عبر الواتساب عند إنشاء طلب جديد. استخدم الخدمة المجانية CallMeBot. 
                  للحصول على الـ API Key أرسل رسالة واتساب إلى <span dir="ltr" className="font-bold">+34 693 543 938</span> (أو ابحث عن CallMeBot api) تحتوي على الكلمة: <span className="font-mono text-green-600 font-bold">I allow callmebot to send me messages</span>
                </p>

                <div className="grid md:grid-cols-2 gap-4 relative z-10">
                  <div>
                    <label className="block text-xs font-bold text-gray-500 mb-1">رقم الهاتف المستلم (مع رمز الدولة بدون +)</label>
                    <input type="text" value={settings.whatsapp_notify?.phone || ''} onChange={e => handleSettingChange('whatsapp_notify', 'phone', e.target.value)} className="w-full bg-slate-50 border border-gray-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-green-500" dir="ltr" placeholder="مثال: 966500000000" />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-gray-500 mb-1">الـ API Key من CallMeBot</label>
                    <input type="text" value={settings.whatsapp_notify?.api_key || ''} onChange={e => handleSettingChange('whatsapp_notify', 'api_key', e.target.value)} className="w-full bg-slate-50 border border-gray-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-green-500" dir="ltr" placeholder="مثال: 123456" />
                  </div>
                  <div className="md:col-span-2 mt-4">
                    <label className="block text-xs font-bold text-gray-500 mb-1">نص الرسالة (المتغيرات المتاحة: {'{customer_name}, {pickup}, {dropoff}'})</label>
                    <textarea value={settings.whatsapp_notify?.template || ''} onChange={e => handleSettingChange('whatsapp_notify', 'template', e.target.value)} className="w-full bg-slate-50 border border-gray-200 rounded-lg px-3 py-3 text-sm outline-none focus:border-green-500 resize-none h-24" dir="rtl"></textarea>
                  </div>
                  <div className="md:col-span-2 mt-2">
                    <button onClick={() => saveSettings('whatsapp_notify')} className="w-full bg-green-50 text-green-600 font-bold py-3 rounded-xl hover:bg-green-100 transition flex justify-center items-center gap-2">
                      <Save size={20} /> حفظ إعدادات الواتساب
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Broadcast Notifications Tab */}
        {activeTab === 'broadcast' && (
          <div className="bg-white rounded-3xl p-8 shadow-sm border border-gray-100 max-w-2xl">
            <div className="flex items-center gap-3 mb-6 pb-4 border-b border-gray-100">
              <div className="w-12 h-12 bg-orange-100 text-orange-600 rounded-2xl flex items-center justify-center">
                <Megaphone size={24} />
              </div>
              <div>
                <h2 className="text-xl font-black text-slate-800">إرسال إشعار فوري لجميع الأجهزة</h2>
                <p className="text-xs text-slate-500">يصل التنبيه كإشعار خارجي في شريط الإشعارات لجميع الهواتف والمتصفحات</p>
              </div>
            </div>

            <form onSubmit={handleSendBroadcast} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-gray-600 mb-2">الفئة المستهدفة</label>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setBroadcastMessage({ ...broadcastMessage, targetRole: 'all' })}
                    className={`p-3 rounded-xl text-xs font-bold border transition ${broadcastMessage.targetRole === 'all' ? 'bg-orange-500 text-white border-orange-500' : 'bg-slate-50 border-gray-200 text-slate-700'}`}
                  >
                    الجميع 👥
                  </button>
                  <button
                    type="button"
                    onClick={() => setBroadcastMessage({ ...broadcastMessage, targetRole: 'driver' })}
                    className={`p-3 rounded-xl text-xs font-bold border transition ${broadcastMessage.targetRole === 'driver' ? 'bg-orange-500 text-white border-orange-500' : 'bg-slate-50 border-gray-200 text-slate-700'}`}
                  >
                    السائقون فقط 🚗
                  </button>
                  <button
                    type="button"
                    onClick={() => setBroadcastMessage({ ...broadcastMessage, targetRole: 'pilgrim' })}
                    className={`p-3 rounded-xl text-xs font-bold border transition ${broadcastMessage.targetRole === 'pilgrim' ? 'bg-orange-500 text-white border-orange-500' : 'bg-slate-50 border-gray-200 text-slate-700'}`}
                  >
                    المعتمرون فقط 🕋
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-600 mb-1">عنوان الإشعار</label>
                <input
                  type="text"
                  required
                  placeholder="مثال: خصم خاص 20% على باقات المزارات اليوم 🚗"
                  value={broadcastMessage.title}
                  onChange={(e) => setBroadcastMessage({ ...broadcastMessage, title: e.target.value })}
                  className="w-full bg-slate-50 border border-gray-200 rounded-xl px-4 py-3 text-sm outline-none focus:border-orange-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-600 mb-1">نص التنبيه</label>
                <textarea
                  required
                  rows={3}
                  placeholder="اكتب رسالة التنبيه التي ستظهر في شاشة القفل وشريط الإشعارات..."
                  value={broadcastMessage.message}
                  onChange={(e) => setBroadcastMessage({ ...broadcastMessage, message: e.target.value })}
                  className="w-full bg-slate-50 border border-gray-200 rounded-xl px-4 py-3 text-sm outline-none focus:border-orange-500 resize-none"
                ></textarea>
              </div>

              <button
                type="submit"
                disabled={isSendingBroadcast}
                className="w-full bg-orange-500 hover:bg-orange-600 text-white font-bold py-4 rounded-xl transition flex justify-center items-center gap-2 shadow-lg shadow-orange-500/20 disabled:opacity-50"
              >
                <Send size={18} />
                {isSendingBroadcast ? 'جاري الإرسال...' : 'إرسال التنبيه الآن لجميع المشتركين 🚀'}
              </button>
            </form>
          </div>
        )}
        
        <div className="mt-12">
          <Footer />
        </div>
      </main>

      {/* Mobile Bottom Navigation */}
      <div className="md:hidden fixed bottom-0 left-0 right-0 bg-white border-t border-gray-100 flex justify-around p-3 z-50 shadow-[0_-10px_20px_rgba(0,0,0,0.05)]">
         <button onClick={() => setActiveTab('live_map')} className={`p-2 flex flex-col items-center gap-1 ${activeTab === 'live_map' ? 'text-red-600' : 'text-gray-400'}`}>
           <MapPin size={22} />
           <span className="text-[10px] font-bold">الخريطة</span>
         </button>
         <button onClick={() => setActiveTab('users')} className={`p-2 flex flex-col items-center gap-1 ${activeTab === 'users' ? 'text-red-600' : 'text-gray-400'}`}>
           <Users size={22} />
           <span className="text-[10px] font-bold">المسجلون</span>
         </button>
         <button onClick={() => setActiveTab('drivers')} className={`p-2 flex flex-col items-center gap-1 ${activeTab === 'drivers' ? 'text-red-600' : 'text-gray-400'}`}>
           <UserPlus size={22} />
           <span className="text-[10px] font-bold">السائقون</span>
         </button>
         <button onClick={() => setActiveTab('offers')} className={`p-2 flex flex-col items-center gap-1 ${activeTab === 'offers' ? 'text-red-600' : 'text-gray-400'}`}>
           <ListIcon size={22} />
           <span className="text-[10px] font-bold">العروض</span>
         </button>
         <button onClick={() => setActiveTab('settlements')} className={`p-2 flex flex-col items-center gap-1 ${activeTab === 'settlements' ? 'text-red-600' : 'text-gray-400'}`}>
           <Wallet size={22} />
           <span className="text-[10px] font-bold">التسويات</span>
         </button>
         <button onClick={() => setActiveTab('settings')} className={`p-2 flex flex-col items-center gap-1 ${activeTab === 'settings' ? 'text-red-600' : 'text-gray-400'}`}>
           <Settings size={22} />
           <span className="text-[10px] font-bold">الإعدادات</span>
         </button>
      </div>
    </div>
  );
}
