import React, { useEffect, useRef, useState, useCallback } from 'react';
import L from 'leaflet';
import { RefreshCw, MapPin, Navigation, Car, User, CreditCard, Wallet, Clock, Eye } from 'lucide-react';
import { supabase } from '../lib/supabase';

const KNOWN_LOCATIONS = {
  'فندق أبراج الكسوة': [21.4339, 39.8139],
  'الحرم المكي': [21.4225, 39.8262],
  'المسجد الحرام': [21.4225, 39.8262],
  'غار حراء': [21.4578, 39.8592],
  'جبل ثور': [21.3783, 39.8504],
  'مسجد قباء': [24.4394, 39.6172],
  'المسجد النبوي': [24.4672, 39.6111],
  'محطة قطار الحرمين': [21.4312, 39.8011],
  'منى': [21.4133, 39.8933],
  'عرفات': [21.3547, 39.9842],
};

function escapeHtml(str) {
  if (typeof str !== 'string') return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function resolveCoords(lat, lng, address) {
  if (typeof lat === 'number' && typeof lng === 'number' && !isNaN(lat) && !isNaN(lng)) {
    return [lat, lng];
  }
  if (address && typeof address === 'string') {
    const match = address.match(/(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)/);
    if (match) {
      return [parseFloat(match[1]), parseFloat(match[2])];
    }
    for (const [key, coords] of Object.entries(KNOWN_LOCATIONS)) {
      if (address.includes(key) || key.includes(address)) {
        return coords;
      }
    }
  }
  return null;
}

const STATUS_META = {
  in_transit: { label: 'في الطريق للوجهة 🚀', color: '#10b981', badge: 'bg-emerald-100 text-emerald-700' },
  picking_up: { label: 'وصل لموقع المعتمر 📍', color: '#f59e0b', badge: 'bg-amber-100 text-amber-700' },
  accepted: { label: 'متجه للمعتمر 🚗', color: '#3b82f6', badge: 'bg-blue-100 text-blue-700' },
};

export default function AdminLiveMap() {
  const mapContainerRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const markersRef = useRef(new Map());
  const routeLayersRef = useRef([]);
  const hasFittedOnceRef = useRef(false);

  const [activeOrders, setActiveOrders] = useState([]);
  const [onlineDrivers, setOnlineDrivers] = useState([]);
  const [selectedOrderId, setSelectedOrderId] = useState(null);
  const [statusFilter, setStatusFilter] = useState('all'); // 'all' | 'in_transit' | 'approaching'
  const [showIdleDrivers, setShowIdleDrivers] = useState(true);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [lastUpdated, setLastUpdated] = useState(null);

  const fetchLiveTrips = useCallback(async () => {
    setIsRefreshing(true);
    try {
      const [{ data: ordersData }, { data: driversData }] = await Promise.all([
        supabase
          .from('orders')
          .select(`
            id, status, pickup_address, dropoff_address, total_amount,
            payment_method, payment_status, created_at,
            pickup_latitude, pickup_longitude, dropoff_latitude, dropoff_longitude,
            driver_id,
            users!orders_customer_id_fkey(full_name, phone_number),
            drivers(id, vehicle_type, license_plate, current_latitude, current_longitude, is_online, users(full_name, phone_number))
          `)
          .in('status', ['accepted', 'picking_up', 'in_transit'])
          .order('created_at', { ascending: false }),
        supabase
          .from('drivers')
          .select('id, vehicle_type, license_plate, current_latitude, current_longitude, is_online, status, users(full_name, phone_number)')
          .eq('is_online', true)
          .eq('status', 'approved'),
      ]);

      if (ordersData) setActiveOrders(ordersData);
      if (driversData) setOnlineDrivers(driversData);
      setLastUpdated(new Date());
    } catch (err) {
      console.error('Admin live map fetch error:', err);
    } finally {
      setIsRefreshing(false);
    }
  }, []);

  // Foreground-only auto-refresh (6s) paused when tab hidden
  useEffect(() => {
    fetchLiveTrips();
    if (!autoRefresh) return;

    let timerId = null;
    const startTimer = () => {
      if (timerId) clearInterval(timerId);
      if (document.visibilityState !== 'visible') return;
      timerId = setInterval(() => {
        if (document.visibilityState === 'visible') {
          fetchLiveTrips();
        }
      }, 6000);
    };

    const handleVis = () => {
      if (document.visibilityState === 'visible') {
        fetchLiveTrips();
        startTimer();
      } else if (timerId) {
        clearInterval(timerId);
        timerId = null;
      }
    };

    startTimer();
    document.addEventListener('visibilitychange', handleVis);
    window.addEventListener('focus', handleVis);
    window.addEventListener('mazar:push-received', fetchLiveTrips);

    return () => {
      if (timerId) clearInterval(timerId);
      document.removeEventListener('visibilitychange', handleVis);
      window.removeEventListener('focus', handleVis);
      window.removeEventListener('mazar:push-received', fetchLiveTrips);
    };
  }, [autoRefresh, fetchLiveTrips]);

  const filteredOrders = activeOrders.filter((o) => {
    if (statusFilter === 'in_transit') return o.status === 'in_transit';
    if (statusFilter === 'approaching') return o.status === 'accepted' || o.status === 'picking_up';
    return true;
  });

  // Render Leaflet map and smoothly update markers
  useEffect(() => {
    if (!mapContainerRef.current) return;

    if (!mapInstanceRef.current) {
      const map = L.map(mapContainerRef.current, {
        zoomControl: false,
        attributionControl: false,
      }).setView([21.4225, 39.8262], 12);

      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
      }).addTo(map);

      L.control.zoom({ position: 'topleft' }).addTo(map);
      mapInstanceRef.current = map;
    }

    const map = mapInstanceRef.current;
    const seenKeys = new Set();
    const boundsPoints = [];
    const activeDriverIds = new Set();

    // Clear route polylines & redraw for active/selected trips
    routeLayersRef.current.forEach((layer) => map.removeLayer(layer));
    routeLayersRef.current = [];

    filteredOrders.forEach((order) => {
      const meta = STATUS_META[order.status] || STATUS_META.accepted;
      const driverName = escapeHtml(order.drivers?.users?.full_name || 'سائق');
      const pilgrimName = escapeHtml(order.users?.full_name || 'معتمر');
      const pickupLabel = escapeHtml(order.pickup_address || '');
      const dropoffLabel = escapeHtml(order.dropoff_address || '');
      const dLat = order.drivers?.current_latitude;
      const dLng = order.drivers?.current_longitude;
      const pCoords = resolveCoords(order.pickup_latitude, order.pickup_longitude, order.pickup_address);
      const dCoords = resolveCoords(order.dropoff_latitude, order.dropoff_longitude, order.dropoff_address);

      if (order.driver_id) activeDriverIds.add(order.driver_id);

      if (typeof dLat === 'number' && typeof dLng === 'number') {
        const key = `order-driver-${order.id}`;
        seenKeys.add(key);
        const coords = [dLat, dLng];
        boundsPoints.push(coords);

        const popupHtml = `
          <div dir="rtl" style="text-align:right;font-family:inherit;min-width:190px;">
            <div style="font-weight:900;color:${meta.color};font-size:13px;margin-bottom:4px;">🚗 ${driverName}</div>
            <div style="font-size:11px;font-weight:bold;color:#111827;">الحالة: ${meta.label}</div>
            <div style="font-size:11px;color:#4b5563;margin-top:2px;">المعتمر: ${pilgrimName}</div>
            <div style="font-size:11px;color:#4b5563;">الوجهة: ${dropoffLabel}</div>
            <div style="font-size:11px;font-weight:900;color:#ea580c;margin-top:3px;">${order.total_amount} د.ج (${order.payment_status === 'paid' ? 'مدفوع بشارجيلي' : 'نقداً'})</div>
          </div>
        `;

        if (markersRef.current.has(key)) {
          const existing = markersRef.current.get(key);
          existing.setLatLng(coords);
          existing.setPopupContent(popupHtml);
        } else {
          const icon = L.divIcon({
            className: 'admin-driver-marker',
            html: `
              <div style="background:${meta.color};width:42px;height:42px;border-radius:50%;display:flex;align-items:center;justify-content:center;border:3px solid #fff;box-shadow:0 4px 14px rgba(0,0,0,0.3);position:relative;">
                <span style="font-size:20px;">🚗</span>
                ${order.status === 'in_transit' ? `<div style="position:absolute;inset:-6px;border:2px solid ${meta.color};border-radius:50%;opacity:0.7;animation:ping 1.8s infinite;"></div>` : ''}
              </div>
            `,
            iconSize: [42, 42],
            iconAnchor: [21, 21],
            popupAnchor: [0, -22],
          });
          const marker = L.marker(coords, { icon, zIndexOffset: 600 }).addTo(map).bindPopup(popupHtml);
          marker.on('click', () => setSelectedOrderId(order.id));
          markersRef.current.set(key, marker);
        }
      }

      // Draw route & endpoints for selected order OR all in_transit orders
      const showRoute = selectedOrderId === order.id || (!selectedOrderId && order.status === 'in_transit');
      if (showRoute) {
        if (pCoords) {
          boundsPoints.push(pCoords);
          const pCircle = L.circleMarker(pCoords, {
            radius: 7,
            color: '#ffffff',
            weight: 2,
            fillColor: '#16a34a',
            fillOpacity: 1,
          })
            .addTo(map)
            .bindPopup(`<div dir="rtl"><b>📍 انطلاق:</b> ${pickupLabel}</div>`);
          routeLayersRef.current.push(pCircle);
        }
        if (dCoords) {
          boundsPoints.push(dCoords);
          const dCircle = L.circleMarker(dCoords, {
            radius: 7,
            color: '#ffffff',
            weight: 2,
            fillColor: '#dc2626',
            fillOpacity: 1,
          })
            .addTo(map)
            .bindPopup(`<div dir="rtl"><b>🏁 وجهة:</b> ${dropoffLabel}</div>`);
          routeLayersRef.current.push(dCircle);
        }
        if (pCoords && dCoords) {
          const line = L.polyline([pCoords, dCoords], {
            color: '#ea580c',
            weight: 3,
            opacity: 0.75,
            dashArray: '6, 6',
          }).addTo(map);
          routeLayersRef.current.push(line);
        }
        if (typeof dLat === 'number' && typeof dLng === 'number') {
          const target = order.status === 'in_transit' && dCoords ? dCoords : pCoords;
          if (target) {
            const liveLine = L.polyline([[dLat, dLng], target], {
              color: meta.color,
              weight: 3.5,
              opacity: 0.9,
            }).addTo(map);
            routeLayersRef.current.push(liveLine);
          }
        }
      }
    });

    // Show online idle drivers if enabled
    if (showIdleDrivers) {
      onlineDrivers.forEach((drv) => {
        if (activeDriverIds.has(drv.id)) return;
        if (typeof drv.current_latitude !== 'number' || typeof drv.current_longitude !== 'number') return;

        const key = `idle-driver-${drv.id}`;
        seenKeys.add(key);
        const coords = [drv.current_latitude, drv.current_longitude];
        boundsPoints.push(coords);

        const dName = escapeHtml(drv.users?.full_name || 'سائق متاح');
        const vType = escapeHtml(drv.vehicle_type || '');
        const popupHtml = `
          <div dir="rtl" style="text-align:right;font-family:inherit;">
            <div style="font-weight:900;color:#475569;font-size:12px;">🟢 ${dName} (متاح)</div>
            <div style="font-size:11px;color:#64748b;">${vType}</div>
          </div>
        `;

        if (markersRef.current.has(key)) {
          const existing = markersRef.current.get(key);
          existing.setLatLng(coords);
          existing.setPopupContent(popupHtml);
        } else {
          const icon = L.divIcon({
            className: 'admin-idle-marker',
            html: `
              <div style="background:#475569;width:32px;height:32px;border-radius:50%;display:flex;align-items:center;justify-content:center;border:2px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,0.25);">
                <span style="font-size:15px;">🚕</span>
              </div>
            `,
            iconSize: [32, 32],
            iconAnchor: [16, 16],
          });
          const marker = L.marker(coords, { icon }).addTo(map).bindPopup(popupHtml);
          markersRef.current.set(key, marker);
        }
      });
    }

    // Remove stale markers
    for (const [key, marker] of markersRef.current.entries()) {
      if (!seenKeys.has(key)) {
        map.removeLayer(marker);
        markersRef.current.delete(key);
      }
    }

    if (!hasFittedOnceRef.current && boundsPoints.length > 0) {
      if (boundsPoints.length === 1) {
        map.setView(boundsPoints[0], 14);
      } else {
        map.fitBounds(L.latLngBounds(boundsPoints), { padding: [45, 45], maxZoom: 15 });
      }
      hasFittedOnceRef.current = true;
    }

    setTimeout(() => {
      try {
        mapInstanceRef.current?.invalidateSize();
      } catch (_) {}
    }, 150);
  }, [filteredOrders, onlineDrivers, selectedOrderId, showIdleDrivers]);

  useEffect(() => {
    return () => {
      if (mapInstanceRef.current) {
        try {
          mapInstanceRef.current.remove();
        } catch (_) {}
        mapInstanceRef.current = null;
      }
      markersRef.current.clear();
      routeLayersRef.current = [];
      hasFittedOnceRef.current = false;
    };
  }, []);

  const focusTripOnMap = (order) => {
    setSelectedOrderId(order.id);
    const map = mapInstanceRef.current;
    if (!map) return;

    const dLat = order.drivers?.current_latitude;
    const dLng = order.drivers?.current_longitude;
    const marker = markersRef.current.get(`order-driver-${order.id}`);

    if (typeof dLat === 'number' && typeof dLng === 'number') {
      map.setView([dLat, dLng], 15, { animate: true });
      marker?.openPopup();
    } else {
      const pCoords = resolveCoords(order.pickup_latitude, order.pickup_longitude, order.pickup_address);
      if (pCoords) {
        map.setView(pCoords, 15, { animate: true });
      }
    }
  };

  const inTransitCount = activeOrders.filter((o) => o.status === 'in_transit').length;
  const approachingCount = activeOrders.filter((o) => o.status === 'accepted' || o.status === 'picking_up').length;

  return (
    <div className="space-y-6 pb-10">
      {/* Top Controls & Summary */}
      <div className="bg-white rounded-3xl p-5 shadow-sm border border-gray-100 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setStatusFilter('all')}
            className={`px-4 py-2 rounded-xl text-xs font-black transition ${statusFilter === 'all' ? 'bg-slate-900 text-white shadow-sm' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
          >
            الكل ({activeOrders.length})
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter('in_transit')}
            className={`px-4 py-2 rounded-xl text-xs font-black transition flex items-center gap-1.5 ${statusFilter === 'in_transit' ? 'bg-emerald-600 text-white shadow-sm' : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'}`}
          >
            <span className="w-2 h-2 rounded-full bg-current animate-pulse"></span>
            الرحلات الجارية الآن ({inTransitCount})
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter('approaching')}
            className={`px-4 py-2 rounded-xl text-xs font-black transition ${statusFilter === 'approaching' ? 'bg-blue-600 text-white shadow-sm' : 'bg-blue-50 text-blue-700 hover:bg-blue-100'}`}
          >
            في الطريق / الانتظار ({approachingCount})
          </button>
          <button
            type="button"
            onClick={() => setShowIdleDrivers((v) => !v)}
            className={`px-3 py-2 rounded-xl text-xs font-bold transition border ${showIdleDrivers ? 'bg-orange-50 border-orange-200 text-orange-700' : 'bg-gray-50 border-gray-200 text-gray-500'}`}
          >
            🚕 السائقون المتاحون ({onlineDrivers.length})
          </button>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          {lastUpdated && (
            <span className="text-[11px] font-bold text-slate-400 flex items-center gap-1">
              <Clock size={12} /> آخر تحديث: {lastUpdated.toLocaleTimeString('ar-DZ')}
            </span>
          )}
          <button
            type="button"
            onClick={() => setAutoRefresh((v) => !v)}
            className={`px-3 py-2 rounded-xl text-xs font-black transition border ${autoRefresh ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : 'bg-gray-100 border-gray-200 text-gray-600'}`}
          >
            {autoRefresh ? '🟢 تحديث تلقائي (6ث)' : '⏸️ تحديث متوقف'}
          </button>
          <button
            type="button"
            onClick={fetchLiveTrips}
            className="bg-orange-500 hover:bg-orange-600 text-white px-4 py-2 rounded-xl text-xs font-black transition flex items-center gap-1.5 shadow-sm"
          >
            <RefreshCw size={14} className={isRefreshing ? 'animate-spin' : ''} />
            تحديث الآن
          </button>
        </div>
      </div>

      {/* Map + Trips List Grid */}
      <div className="grid lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white rounded-3xl p-3 shadow-sm border border-gray-100">
          <div className="relative w-full h-[480px] rounded-2xl overflow-hidden border border-orange-100">
            <div ref={mapContainerRef} className="w-full h-full" />
            <div className="absolute top-3 right-3 z-[400] bg-white/95 backdrop-blur px-3.5 py-1.5 rounded-full text-xs font-black text-slate-800 shadow border border-gray-100 flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse"></span>
              <span>خريطة المراقبة الحية للرحلات</span>
            </div>
          </div>
        </div>

        {/* Active Trips Cards */}
        <div className="space-y-3 max-h-[505px] overflow-y-auto pr-1">
          {filteredOrders.length === 0 ? (
            <div className="bg-white rounded-3xl p-10 text-center border border-dashed border-gray-200 text-gray-400">
              <Navigation size={40} className="mx-auto mb-3 opacity-40" />
              <p className="font-bold text-sm">لا توجد رحلات نشطة حالياً ضمن هذا التصنيف</p>
              <p className="text-xs mt-1">تظهر هنا الرحلات المقبولة والجارية فور انطلاق السائقين</p>
            </div>
          ) : (
            filteredOrders.map((order) => {
              const meta = STATUS_META[order.status] || STATUS_META.accepted;
              const isSelected = selectedOrderId === order.id;
              const hasGps = typeof order.drivers?.current_latitude === 'number' && typeof order.drivers?.current_longitude === 'number';

              return (
                <div
                  key={order.id}
                  onClick={() => focusTripOnMap(order)}
                  className={`bg-white rounded-2xl p-4 border-2 cursor-pointer transition shadow-xs hover:shadow-md ${isSelected ? 'border-orange-500 ring-2 ring-orange-100' : 'border-gray-100'}`}
                >
                  <div className="flex items-center justify-between gap-2 mb-2.5">
                    <span className={`text-[11px] font-black px-2.5 py-1 rounded-full ${meta.badge}`}>
                      {meta.label}
                    </span>
                    <span className="text-sm font-black text-orange-600">{order.total_amount} د.ج</span>
                  </div>

                  <div className="space-y-1.5 text-xs mb-3">
                    <div className="flex items-center gap-2 font-bold text-slate-800">
                      <Car size={14} className="text-orange-500 shrink-0" />
                      <span>السائق: {order.drivers?.users?.full_name || 'غير محدد'}</span>
                      {order.drivers?.vehicle_type && (
                        <span className="text-[10px] text-slate-400">({order.drivers.vehicle_type})</span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 font-bold text-slate-600">
                      <User size={14} className="text-blue-500 shrink-0" />
                      <span>المعتمر: {order.users?.full_name || 'معتمر'}</span>
                    </div>
                    <div className="flex items-start gap-2 text-slate-500">
                      <MapPin size={14} className="text-emerald-500 shrink-0 mt-0.5" />
                      <span className="truncate">من: {order.pickup_address}</span>
                    </div>
                    <div className="flex items-start gap-2 text-slate-700 font-bold">
                      <Navigation size={14} className="text-red-500 shrink-0 mt-0.5" />
                      <span className="truncate">إلى: {order.dropoff_address}</span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-2.5 border-t border-gray-100 text-[11px]">
                    <span className={`font-bold flex items-center gap-1 ${order.payment_status === 'paid' ? 'text-emerald-600' : 'text-amber-600'}`}>
                      {order.payment_status === 'paid' ? <CreditCard size={12} /> : <Wallet size={12} />}
                      {order.payment_status === 'paid' ? 'مدفوع بشارجيلي' : 'نقداً عند السائق'}
                    </span>

                    <span className={`font-black flex items-center gap-1 ${hasGps ? 'text-orange-600' : 'text-gray-400'}`}>
                      <Eye size={12} />
                      {hasGps ? 'عرض على الخريطة' : 'بانتظار GPS السائق'}
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
