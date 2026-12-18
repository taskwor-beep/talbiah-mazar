import React, { useState } from 'react';
import { MapPin, Navigation, Car, ShieldCheck, Wallet, Search, Star, X, User, Facebook, Twitter, Instagram, Smartphone, Download, Wrench } from 'lucide-react';
import toast, { Toaster } from 'react-hot-toast';
import { supabase } from './lib/supabase';
import Footer from './components/Footer';
import PilgrimDashboard from './components/PilgrimDashboard';
import DriverDashboard from './components/DriverDashboard';
import AdminDashboard from './components/AdminDashboard';
import GlobalPopups from './components/GlobalPopups';
import OEMBatteryModal from './components/OEMBatteryModal';
import DeveloperDiagnosticsModal from './components/DeveloperDiagnosticsModal';
import SplashScreen from './components/SplashScreen';
import { loginOneSignalUser, logoutOneSignal, requestNotificationPermission } from './lib/onesignal';
import { hashPassword, verifyPassword } from './lib/auth';

export default function App() {
  const [pickup, setPickup] = useState('');
  const [dropoff, setDropoff] = useState('');
  
  // Auth Modal State
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [authType, setAuthType] = useState('pilgrim_login'); // 'pilgrim_login' | 'driver_register' | 'pilgrim_register' | 'admin_login'
  const [isLoggedIn, setIsLoggedIn] = useState(localStorage.getItem('isLoggedIn') === 'true');
  const [currentView, setCurrentView] = useState(localStorage.getItem('currentView') || 'landing');
  const [userName, setUserName] = useState(localStorage.getItem('userName') || '');
  const [userRole, setUserRole] = useState(localStorage.getItem('userRole') || 'pilgrim');
  const [userId, setUserId] = useState(localStorage.getItem('userId') || '');
  const [userEmail, setUserEmail] = useState(localStorage.getItem('userEmail') || '');
  const [deferredPrompt, setDeferredPrompt] = useState(null);
  const [isOEMModalOpen, setIsOEMModalOpen] = useState(false);
  const [isDiagnosticsOpen, setIsDiagnosticsOpen] = useState(false);
  const [appReturnDeepLink, setAppReturnDeepLink] = useState(null);
  const [showSplash, setShowSplash] = useState(() => {
    try {
      return !window.location.search.includes('payment_status=');
    } catch {
      return true;
    }
  });

  React.useEffect(() => {
    const handleBeforeInstall = (e) => {
      e.preventDefault();
      setDeferredPrompt(e);
    };
    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    return () => window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
  }, []);

  const handleInstallClick = async () => {
    if (deferredPrompt) {
      deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        toast.success('شكراً لتثبيت تطبيق مزار!');
      }
      setDeferredPrompt(null);
    } else {
      toast('لتثبيت التطبيق على هاتفك: اختر "إضافة إلى الشاشة الرئيسية" من خيارات المتصفح 📲', { icon: '📲' });
    }
  };

  React.useEffect(() => {
    localStorage.setItem('isLoggedIn', isLoggedIn);
    localStorage.setItem('currentView', currentView);
    localStorage.setItem('userName', userName);
    localStorage.setItem('userRole', userRole);
    if (userId) localStorage.setItem('userId', userId);
    if (userEmail) localStorage.setItem('userEmail', userEmail);
  }, [isLoggedIn, currentView, userName, userRole, userId, userEmail]);

  React.useEffect(() => {
    if (!isLoggedIn || !userId) return;

    const syncIdentity = () => {
      loginOneSignalUser(userId, userRole, userName);
    };

    syncIdentity();
    requestNotificationPermission();

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        syncIdentity();
      }
    };

    window.addEventListener('focus', syncIdentity);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      window.removeEventListener('focus', syncIdentity);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [isLoggedIn, userId, userRole, userName]);

  React.useEffect(() => {
    const search = window.location.search;
    const params = new URLSearchParams(search);
    if (search.includes('admin') && !isLoggedIn) {
      openAuthModal('admin_login');
    } else if (params.has('payment_status')) {
      const pStatus = params.get('payment_status') || 'success';
      const oId = params.get('order_id') || '';
      const fromApp = params.get('from_app') === '1';

      if (fromApp && !window.NativeBridge) {
        const deepLink = `mazar://payment-callback?payment_status=${encodeURIComponent(pStatus)}&order_id=${encodeURIComponent(oId)}`;
        setAppReturnDeepLink(deepLink);
        try {
          window.location.href = deepLink;
        } catch (_) {}
        return;
      }

      const savedUserId = localStorage.getItem('userId');
      if (savedUserId) {
        setIsLoggedIn(true);
        setCurrentView('dashboard');
        setUserRole(localStorage.getItem('userRole') || 'pilgrim');
      } else {
        openAuthModal('pilgrim_login');
      }
    }
  }, [isLoggedIn]);

  const mazarat = [
    { name: 'غار حراء', price: '1500', rating: '4.9' },
    { name: 'جبل ثور', price: '1200', rating: '4.8' },
    { name: 'مسجد قباء (المدينة)', price: '800', rating: '5.0' },
  ];

  const openAuthModal = (type) => {
    setAuthType(type);
    setIsAuthModalOpen(true);
  };

  const closeAuthModal = () => {
    setIsAuthModalOpen(false);
  };

  const handleAuthSubmit = async (e) => {
    e.preventDefault();
    const phoneInput = e.target.querySelector('input[type="tel"]').value;
    const passwordInput = e.target.querySelector('input[type="password"]').value;
    const nameInput = e.target.querySelector('input[type="text"]')?.value;

    const toastId = toast.loading('جاري التحقق...');

    try {
      if (authType === 'pilgrim_register' || authType === 'driver_register') {
        const role = authType === 'driver_register' ? 'driver' : 'pilgrim';
        const hashedPassword = await hashPassword(passwordInput);

        const { data, error } = await supabase.from('users').insert([{
          full_name: nameInput,
          phone_number: phoneInput,
          password_hash: hashedPassword,
          role: role
        }]).select().single();

        if (error) throw error;

        if (role === 'driver') {
          const vehicleSelect = e.target.querySelector('select').value;
          await supabase.from('drivers').insert([{ user_id: data.id, vehicle_type: vehicleSelect }]);
        }

        setUserId(data.id);
        setUserName(data.full_name);
        setUserRole(data.role);
        setUserEmail(data.email || '');
        localStorage.setItem('userId', data.id);
        localStorage.setItem('userEmail', data.email || '');
        setIsLoggedIn(true);
        setCurrentView('dashboard');
        closeAuthModal();

        loginOneSignalUser(data.id, data.role, data.full_name);
        toast.success('تم إنشاء الحساب بنجاح!', { id: toastId });
      } else if (authType === 'admin_login') {
        const cleanIdentifier = phoneInput.trim();
        const { data: adminUser, error: adminErr } = await supabase
          .from('users')
          .select('*')
          .eq('role', 'admin')
          .or(`phone_number.eq.${cleanIdentifier},email.eq.${cleanIdentifier}`)
          .limit(1)
          .maybeSingle();

        if (adminErr || !adminUser) {
          throw new Error('بيانات دخول الإدارة غير صحيحة');
        }

        const { valid, needsUpgrade } = await verifyPassword(passwordInput, adminUser.password_hash);
        if (!valid) {
          throw new Error('كلمة مرور الإدارة غير صحيحة');
        }

        if (needsUpgrade) {
          const upgraded = await hashPassword(passwordInput);
          supabase.from('users').update({ password_hash: upgraded }).eq('id', adminUser.id).then(() => {});
        }

        setUserId(adminUser.id);
        setUserName(adminUser.full_name || 'المدير العام');
        setUserRole('admin');
        setUserEmail(adminUser.email || 'madaniameur26@gmail.com');
        localStorage.setItem('userId', adminUser.id);
        localStorage.setItem('userEmail', adminUser.email || 'madaniameur26@gmail.com');
        setIsLoggedIn(true);
        setCurrentView('dashboard');
        closeAuthModal();
        loginOneSignalUser(adminUser.id, 'admin', adminUser.full_name || 'المدير العام');
        toast.success('تم تسجيل الدخول كمدير بنجاح', { id: toastId });
      } else {
        const { data, error } = await supabase
          .from('users')
          .select('*')
          .eq('phone_number', phoneInput.trim())
          .maybeSingle();

        if (error || !data) throw new Error('رقم الهاتف أو كلمة المرور غير صحيحة');

        const { valid, needsUpgrade } = await verifyPassword(passwordInput, data.password_hash);
        if (!valid) throw new Error('رقم الهاتف أو كلمة المرور غير صحيحة');

        if (needsUpgrade) {
          const upgraded = await hashPassword(passwordInput);
          supabase.from('users').update({ password_hash: upgraded }).eq('id', data.id).then(() => {});
        }

        setUserId(data.id);
        setUserName(data.full_name);
        setUserRole(data.role);
        setUserEmail(data.email || '');
        localStorage.setItem('userId', data.id);
        localStorage.setItem('userEmail', data.email || '');
        setIsLoggedIn(true);
        setCurrentView('dashboard');
        closeAuthModal();

        loginOneSignalUser(data.id, data.role, data.full_name);
        toast.success('تم تسجيل الدخول بنجاح!', { id: toastId });
      }
    } catch (err) {
      toast.error(err.message || 'حدث خطأ غير متوقع', { id: toastId });
    }
  };

  const handleLogout = () => {
    logoutOneSignal();
    setIsLoggedIn(false);
    setCurrentView('landing');
    setUserName('');
    setUserId('');
    setUserEmail('');
    localStorage.removeItem('userId');
    localStorage.removeItem('userEmail');
    toast('تم تسجيل الخروج');
  };

  const handleHeroSearch = (customDropoff = null) => {
    const chosenDropoff = typeof customDropoff === 'string' ? customDropoff : dropoff;
    try {
      if (pickup.trim()) sessionStorage.setItem('mazar_draft_pickup', pickup.trim());
      if (chosenDropoff && chosenDropoff.trim()) sessionStorage.setItem('mazar_draft_dropoff', chosenDropoff.trim());
    } catch (_) {}

    if (isLoggedIn) {
      setCurrentView('dashboard');
    } else {
      openAuthModal('pilgrim_login');
    }
  };

  if (appReturnDeepLink) {
    return (
      <div className="min-h-screen bg-orange-50 flex items-center justify-center p-6 font-sans text-center" dir="rtl">
        <div className="bg-white rounded-3xl p-8 max-w-md w-full shadow-xl border border-orange-100 space-y-5">
          <img src="/logo-circle.png" alt="مزار" className="w-16 h-16 rounded-full mx-auto shadow-md object-cover" />
          <h2 className="text-2xl font-black text-gray-900">اكتملت العودة من بوابة الدفع</h2>
          <p className="text-sm font-bold text-gray-500">اضغط على الزر أدناه للعودة مباشرة إلى تطبيق مزار والتحقق من رحلتك.</p>
          <a
            href={appReturnDeepLink}
            className="block w-full bg-gradient-to-r from-orange-500 to-red-600 text-white font-black py-4 rounded-2xl shadow-lg"
          >
            العودة إلى تطبيق مزار 📲
          </a>
          <button
            type="button"
            onClick={() => setAppReturnDeepLink(null)}
            className="text-xs font-bold text-gray-400 hover:text-gray-600"
          >
            المتابعة في المتصفح
          </button>
        </div>
      </div>
    );
  }

  if (isLoggedIn && currentView === 'dashboard') {
    return (
      <>
        {showSplash && <SplashScreen onFinish={() => setShowSplash(false)} />}
        <Toaster />
        <GlobalPopups userRole={userRole} />
        <OEMBatteryModal isOpen={isOEMModalOpen} onClose={() => setIsOEMModalOpen(false)} />
        <DeveloperDiagnosticsModal 
          isOpen={isDiagnosticsOpen} 
          onClose={() => setIsDiagnosticsOpen(false)} 
          currentUserEmail={userEmail}
          userId={userId}
          userRole={userRole}
        />
        {userRole === 'admin' ? (
          <AdminDashboard
            userName={userName || 'مدير النظام'}
            userEmail={userEmail}
            onOpenDiagnostics={() => setIsDiagnosticsOpen(true)}
            onLogout={handleLogout}
            onGoHome={() => setCurrentView('landing')}
          />
        ) : userRole === 'driver' ? (
          <DriverDashboard 
            userName={userName} 
            userId={userId}
            onLogout={handleLogout} 
            onGoHome={() => setCurrentView('landing')}
            onOpenBatterySettings={() => setIsOEMModalOpen(true)}
          />
        ) : (
          <PilgrimDashboard 
            userName={userName} 
            userId={userId}
            onLogout={handleLogout} 
            onGoHome={() => setCurrentView('landing')} 
            onOpenBatterySettings={() => setIsOEMModalOpen(true)}
            onUpdateUserName={(newName) => {
              setUserName(newName);
              localStorage.setItem('userName', newName);
            }}
          />
        )}
      </>
    );
  }

  return (
    <div className="min-h-screen font-sans text-gray-900 bg-orange-50 selection:bg-orange-200">
      {showSplash && <SplashScreen onFinish={() => setShowSplash(false)} />}
      <Toaster />
      
      {/* Navbar */}
      <nav className="absolute top-0 w-full z-40 p-6 flex justify-between items-center max-w-7xl mx-auto left-0 right-0">
        <div 
          className="flex items-center gap-2 cursor-pointer" 
          onDoubleClick={() => openAuthModal('admin_login')}
          title="مزار"
        >
          <img src="/logo-app.png" alt="شعار مزار" className="w-11 h-11 rounded-xl shadow-lg object-cover" />
          <span className="text-2xl font-black text-transparent bg-clip-text bg-gradient-to-r from-red-700 to-orange-600 select-none">
            مزار
          </span>
        </div>
        <div className="flex items-center gap-2 sm:gap-3">
          <a 
            href="/downloads/mazar.apk" 
            download="mazar.apk"
            className="bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white px-3 py-1.5 sm:px-4 sm:py-2 rounded-full font-bold text-xs sm:text-sm flex items-center gap-1.5 transition shadow-sm hover:shadow-md hover:-translate-y-0.5"
            title="تحميل تطبيق الأندرويد المباشر APK"
          >
            <Download size={16} /> <span>تحميل APK</span>
          </a>
          <button 
            onClick={handleInstallClick} 
            className="bg-white/80 hover:bg-white text-orange-600 px-3 py-1.5 sm:px-4 sm:py-2 rounded-full font-bold text-xs sm:text-sm flex items-center gap-1.5 transition shadow-sm border border-orange-200"
            title="تثبيت التطبيق على الجوال"
          >
            <Smartphone size={16} /> تثبيت
          </button>
          {isLoggedIn ? (
            <div className="flex items-center gap-2 sm:gap-3 bg-white px-3 sm:px-4 py-1.5 sm:py-2 rounded-full shadow-sm border border-orange-100">
              <button 
                onClick={() => setCurrentView('dashboard')}
                className="flex items-center gap-2 hover:opacity-80 transition"
              >
                <div className="bg-orange-100 p-1 sm:p-1.5 rounded-full text-orange-600">
                  <User size={16} className="sm:w-5 sm:h-5" />
                </div>
                <span className="font-bold text-gray-800 text-xs sm:text-base hidden sm:block">لوحة التحكم</span>
                <span className="font-bold text-gray-800 text-xs sm:hidden">لوحتي</span>
              </button>
              <button 
                onClick={handleLogout}
                className="text-xs sm:text-sm text-red-500 font-bold ml-1 sm:ml-2 border-l pl-2 sm:pl-3 border-gray-200 hover:text-red-700 transition"
              >
                خروج
              </button>
            </div>
          ) : (
            <>
              <button 
                onClick={() => openAuthModal('driver_register')}
                className="text-gray-700 font-bold text-xs sm:text-base hover:text-orange-600 transition"
              >
                انضم كسائق
              </button>
              <button 
                onClick={() => openAuthModal('pilgrim_login')}
                className="bg-white text-orange-600 px-4 sm:px-5 py-2 sm:py-2.5 rounded-full font-bold text-xs sm:text-base shadow-md hover:shadow-lg transition"
              >
                تسجيل الدخول
              </button>
            </>
          )}
        </div>
      </nav>

      {/* Hero Section */}
      <section className="relative pt-32 pb-20 lg:pt-48 lg:pb-32 overflow-hidden flex items-center min-h-[90vh]">
        <div className="absolute inset-0 bg-gradient-to-br from-orange-100 via-yellow-50 to-red-50 -z-10"></div>
        {/* Decorative background blur */}
        <div className="absolute top-20 right-0 w-96 h-96 bg-red-400 rounded-full mix-blend-multiply filter blur-3xl opacity-20 -z-10"></div>
        <div className="absolute top-40 left-10 w-72 h-72 bg-yellow-400 rounded-full mix-blend-multiply filter blur-3xl opacity-30 -z-10"></div>

        <div className="max-w-7xl mx-auto px-6 grid lg:grid-cols-2 gap-12 items-center w-full">
          
          <div className="text-right z-10">
            <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white/60 border border-orange-200 text-orange-700 text-sm font-bold mb-6 backdrop-blur-md">
              <span className="relative flex h-3 w-3">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-orange-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-3 w-3 bg-orange-500"></span>
              </span>
              متوفرون الآن في مكة والمدينة
            </div>
            
            <h1 className="text-5xl lg:text-7xl font-black leading-[1.2] mb-6 text-gray-900">
              رفيقك الموثوق <br />
              في <span className="text-transparent bg-clip-text bg-gradient-to-r from-red-600 to-yellow-500">البقاع المقدسة</span>
            </h1>
            
            <p className="text-xl text-gray-600 mb-6 leading-relaxed max-w-lg">
              خدمة نقل آمنة وسريعة للحجاج والمعتمرين. نوصلك إلى المزارات التاريخية أو أي وجهة تختارها براحة تامة والدفع بالدينار الجزائري.
            </p>

            {/* APK Direct Download & OEM Battery Optimizations */}
            <div className="flex flex-wrap items-center gap-3 mb-8">
              <a 
                href="/downloads/mazar.apk" 
                download="mazar.apk" 
                className="bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-black px-5 py-3 rounded-2xl shadow-lg shadow-emerald-600/20 hover:shadow-emerald-600/35 hover:-translate-y-0.5 transition flex items-center gap-2 text-sm sm:text-base"
              >
                <Download size={20} />
                <span>تحميل تطبيق مزار (APK للأندرويد)</span>
                <span className="bg-white/20 text-[10px] px-2 py-0.5 rounded-full font-sans">v2.8</span>
              </a>
              <button 
                onClick={() => setIsOEMModalOpen(true)}
                className="bg-white/90 hover:bg-white text-orange-700 border border-orange-200 font-bold px-4 py-3 rounded-2xl shadow-sm hover:shadow transition flex items-center gap-2 text-xs sm:text-sm"
              >
                <ShieldCheck size={18} className="text-orange-500" />
                <span>ضبط بطارية شاومي وسامسونج</span>
              </button>
            </div>

            {/* Search Box */}
            <div className="bg-white p-4 rounded-3xl shadow-[0_20px_50px_rgba(234,88,12,0.1)] border border-orange-100/50 max-w-lg relative z-20">
              <div className="space-y-3">
                <div className="relative">
                  <div className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-400">
                    <div className="w-4 h-4 rounded-full border-4 border-orange-500"></div>
                  </div>
                  <input 
                    type="text" 
                    placeholder="موقعك الحالي (مثال: فندق أبراج الكسوة)"
                    className="w-full bg-gray-50 border border-gray-100 text-gray-900 rounded-2xl py-4 pr-12 pl-4 outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-200 transition"
                    value={pickup}
                    onChange={(e) => setPickup(e.target.value)}
                  />
                </div>
                
                <div className="relative">
                  <div className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-400">
                    <MapPin className="text-red-500" size={20} />
                  </div>
                  <input 
                    type="text" 
                    placeholder="إلى أين تريد الذهاب؟ (مثال: غار حراء)"
                    className="w-full bg-gray-50 border border-gray-100 text-gray-900 rounded-2xl py-4 pr-12 pl-4 outline-none focus:border-red-500 focus:ring-2 focus:ring-red-200 transition"
                    value={dropoff}
                    onChange={(e) => setDropoff(e.target.value)}
                  />
                </div>
                
                <button type="button" onClick={() => handleHeroSearch()} className="w-full bg-gradient-to-r from-red-600 to-orange-500 text-white font-bold text-lg py-4 rounded-2xl hover:shadow-[0_10px_25px_rgba(234,88,12,0.3)] hover:-translate-y-1 transition-all flex items-center justify-center gap-2">
                  <Search size={24} />
                  ابحث عن سائق
                </button>
              </div>
            </div>
          </div>

          <div className="relative z-10 hidden lg:block">
            {/* Abstract Decorative Cards representing rides/destinations */}
            <div className="relative w-full h-[500px]">
              {mazarat.map((place, idx) => (
                <div 
                  key={idx} 
                  onClick={() => handleHeroSearch(place.name)}
                  className={`absolute bg-white p-5 rounded-3xl shadow-xl border border-gray-50 w-72 backdrop-blur-sm transition-transform hover:scale-105 cursor-pointer
                    ${idx === 0 ? 'top-10 right-0 z-30' : idx === 1 ? 'top-40 left-10 z-20' : 'bottom-10 right-20 z-10'}
                  `}
                >
                  <div className="flex justify-between items-start mb-4">
                    <div className="bg-orange-100 text-orange-600 p-2 rounded-xl">
                      <MapPin size={24} />
                    </div>
                    <div className="flex items-center text-yellow-500 text-sm font-bold bg-yellow-50 px-2 py-1 rounded-lg">
                      {place.rating} <Star size={14} className="fill-yellow-500 mr-1" />
                    </div>
                  </div>
                  <h3 className="text-lg font-bold mb-1">{place.name}</h3>
                  <p className="text-gray-500 text-sm mb-4">رحلة مباشرة مريحة</p>
                  <div className="flex justify-between items-center border-t border-gray-100 pt-4">
                    <span className="text-sm text-gray-500">يبدأ من</span>
                    <span className="text-xl font-black text-red-600">{place.price} <span className="text-sm font-bold">د.ج</span></span>
                  </div>
                </div>
              ))}
            </div>
          </div>

        </div>
      </section>

      {/* Features Section */}
      <section className="py-20 bg-white">
        <div className="max-w-7xl mx-auto px-6">
          <div className="text-center mb-16">
            <h2 className="text-3xl lg:text-4xl font-black mb-4">لماذا تختار مزار؟</h2>
            <p className="text-gray-500 max-w-2xl mx-auto text-lg">صممنا خدمتنا خصيصاً لتلبية احتياجات المعتمرين والحجاج بكل أريحية وثقة.</p>
          </div>
          
          <div className="grid md:grid-cols-3 gap-8">
            <div className="p-8 rounded-3xl bg-orange-50 border border-orange-100 hover:-translate-y-2 transition-transform">
              <div className="w-16 h-16 bg-white rounded-2xl flex items-center justify-center text-orange-600 mb-6 shadow-sm">
                <Wallet size={32} />
              </div>
              <h3 className="text-xl font-bold mb-3">الدفع بالدينار الجزائري</h3>
              <p className="text-gray-600 leading-relaxed">
                لا داعي للقلق حول تحويل العملات. يمكنك الدفع بسهولة وأمان عبر بطاقتك باستخدام Chargily بالدينار الجزائري مباشرة.
              </p>
            </div>

            <div className="p-8 rounded-3xl bg-red-50 border border-red-100 hover:-translate-y-2 transition-transform">
              <div className="w-16 h-16 bg-white rounded-2xl flex items-center justify-center text-red-600 mb-6 shadow-sm">
                <ShieldCheck size={32} />
              </div>
              <h3 className="text-xl font-bold mb-3">سائقون موثوقون</h3>
              <p className="text-gray-600 leading-relaxed">
                جميع السائقين مسجلون ومعتمدون لضمان أقصى درجات الأمان والراحة خلال تنقلاتك في البقاع المقدسة.
              </p>
            </div>

            <div className="p-8 rounded-3xl bg-yellow-50 border border-yellow-100 hover:-translate-y-2 transition-transform">
              <div className="w-16 h-16 bg-white rounded-2xl flex items-center justify-center text-yellow-600 mb-6 shadow-sm">
                <Car size={32} />
              </div>
              <h3 className="text-xl font-bold mb-3">سيارات مريحة</h3>
              <p className="text-gray-600 leading-relaxed">
                أسطول سيارات حديث ومكيف يتسع للأفراد والعائلات، لضمان راحتك خاصة بعد أداء المناسك.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Footer */}
      <Footer onJoinAsDriver={() => openAuthModal('driver_register')} />

      {/* Auth Modal */}
      {isAuthModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={closeAuthModal}></div>
          <div className="relative bg-white rounded-3xl shadow-2xl w-full max-w-md p-8 overflow-hidden">
            {/* Decorative background in modal */}
            <div className="absolute top-0 right-0 w-full h-32 bg-gradient-to-r from-red-500 to-orange-500 opacity-10 pointer-events-none"></div>
            
            <button 
              onClick={closeAuthModal}
              className="absolute top-4 left-4 p-2 text-gray-400 hover:text-gray-700 bg-gray-50 rounded-full transition-colors z-[60]"
            >
              <X size={20} />
            </button>

            <div className="relative z-10">
              <img src="/logo-circle.png" alt="مزار" className="w-14 h-14 rounded-full shadow-md mb-3 object-cover" />
              <h2 className="text-2xl font-black mb-2 text-gray-900">
                {authType === 'admin_login' ? 'دخول الإدارة' :
                 authType === 'pilgrim_login' ? 'تسجيل دخول المعتمر' : 
                 authType === 'pilgrim_register' ? 'إنشاء حساب معتمر' : 'انضم إلينا كسائق'}
              </h2>
              <p className="text-gray-500 text-sm mb-6">
                {authType === 'admin_login' ? 'سجل دخولك كمدير لإدارة المنصة.' :
                 authType === 'pilgrim_login' 
                  ? 'سجل دخولك لحجز رحلتك بكل سهولة وتتبعها.' 
                  : authType === 'pilgrim_register'
                  ? 'أنشئ حساباً جديداً للبدء في طلب سائقك الخاص.'
                  : 'ابدأ بجني الأرباح وتقديم خدمة راقية لضيوف الرحمن.'}
              </p>

              <form className="space-y-4" onSubmit={handleAuthSubmit}>
                {(authType === 'driver_register' || authType === 'pilgrim_register') && (
                  <div>
                    <label className="block text-sm font-bold text-gray-700 mb-1">الاسم الكامل</label>
                    <input 
                      type="text" 
                      className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-3 outline-none focus:border-orange-500 focus:ring-1 focus:ring-orange-500 transition"
                      placeholder="أدخل اسمك الكامل"
                    />
                  </div>
                )}
                
                <div>
                  <label className="block text-sm font-bold text-gray-700 mb-1">
                    {authType === 'admin_login' ? 'اسم المستخدم' : 'رقم الهاتف'}
                  </label>
                  <input 
                    type="tel" 
                    autoComplete="username"
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-3 outline-none focus:border-orange-500 focus:ring-1 focus:ring-orange-500 transition text-left"
                    placeholder={authType === 'admin_login' ? "رقم هاتف الإدارة أو البريد" : "+966 5X XXX XXXX"}
                    dir="ltr"
                  />
                  {authType === 'pilgrim_register' && (
                    <p className="text-xs text-orange-600 font-bold mt-1 text-right">
                      ملاحظة هامة: يرجى كتابة رقم هاتف مرتبط بـ (واتساب) لتسهيل تواصل السائقين معك.
                    </p>
                  )}
                </div>

                {authType === 'driver_register' && (
                  <div>
                    <label className="block text-sm font-bold text-gray-700 mb-1">نوع السيارة</label>
                    <select className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-3 outline-none focus:border-orange-500 focus:ring-1 focus:ring-orange-500 transition">
                      <option>سيدان (4 ركاب)</option>
                      <option>عائلية (7 ركاب)</option>
                      <option>باص صغير (12 راكب)</option>
                    </select>
                  </div>
                )}

                <div>
                  <label className="block text-sm font-bold text-gray-700 mb-1">كلمة المرور</label>
                  <input 
                    type="password" 
                    className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-3 outline-none focus:border-orange-500 focus:ring-1 focus:ring-orange-500 transition"
                    placeholder="********"
                    autoComplete="current-password"
                  />
                </div>

                <button 
                  type="submit"
                  className="w-full bg-gradient-to-r from-red-600 to-orange-500 text-white font-bold text-lg py-3 rounded-xl hover:shadow-lg hover:-translate-y-0.5 transition-all mt-4"
                >
                  {(authType === 'pilgrim_login' || authType === 'admin_login') ? 'دخول' : 'تسجيل حساب جديد'}
                </button>
              </form>

              <div className="mt-6 text-center text-sm text-gray-500 relative z-20 flex flex-col gap-2">
                {authType === 'pilgrim_login' ? (
                  <>
                    <div>ليس لديك حساب؟ <button type="button" onClick={() => setAuthType('pilgrim_register')} className="text-orange-600 font-bold hover:underline relative z-30">سجل الآن</button></div>
                    {window.location.search.includes('admin') && (
                      <div>دخول الإدارة؟ <button type="button" onClick={() => setAuthType('admin_login')} className="text-slate-600 font-bold hover:underline relative z-30">اضغط هنا</button></div>
                    )}
                  </>
                ) : authType === 'admin_login' ? (
                  <div>عودة للمعتمرين؟ <button type="button" onClick={() => setAuthType('pilgrim_login')} className="text-orange-600 font-bold hover:underline relative z-30">دخول معتمر</button></div>
                ) : (
                  <div>لديك حساب مسبقاً؟ <button type="button" onClick={() => setAuthType('pilgrim_login')} className="text-orange-600 font-bold hover:underline relative z-30">سجل الدخول</button></div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      <OEMBatteryModal isOpen={isOEMModalOpen} onClose={() => setIsOEMModalOpen(false)} />
      <DeveloperDiagnosticsModal 
        isOpen={isDiagnosticsOpen} 
        onClose={() => setIsDiagnosticsOpen(false)} 
        currentUserEmail={userEmail}
        userId={userId}
        userRole={userRole}
      />
    </div>
  );
}
