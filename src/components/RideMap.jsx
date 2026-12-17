import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';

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

function extractCoordsFromString(str) {
  if (!str || typeof str !== 'string') return null;
  const match = str.match(/(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)/);
  if (match) {
    const lat = parseFloat(match[1]);
    const lng = parseFloat(match[2]);
    if (!isNaN(lat) && !isNaN(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
      return [lat, lng];
    }
  }
  return null;
}

function resolveKnownOrExtractedCoords(address) {
  if (!address || typeof address !== 'string') return null;
  const extracted = extractCoordsFromString(address);
  if (extracted) return extracted;
  for (const [key, coords] of Object.entries(KNOWN_LOCATIONS)) {
    if (address.includes(key) || key.includes(address)) {
      return coords;
    }
  }
  return null;
}

function isValidCoordPair(coords) {
  return (
    Array.isArray(coords) &&
    coords.length === 2 &&
    typeof coords[0] === 'number' &&
    typeof coords[1] === 'number' &&
    !isNaN(coords[0]) &&
    !isNaN(coords[1]) &&
    coords[0] >= -90 &&
    coords[0] <= 90 &&
    coords[1] >= -180 &&
    coords[1] <= 180
  );
}

async function fetchOsrmRoute(fromCoords, toCoords, signal) {
  const url = `https://router.project-osrm.org/route/v1/driving/${fromCoords[1]},${fromCoords[0]};${toCoords[1]},${toCoords[0]}?overview=full&geometries=geojson`;
  const res = await fetch(url, { signal });
  if (!res.ok) return null;
  const data = await res.json();
  const route = data?.routes?.[0];
  if (!route?.geometry?.coordinates?.length) return null;
  return {
    latlngs: route.geometry.coordinates.map(([lng, lat]) => [lat, lng]),
    distanceKm: (route.distance / 1000).toFixed(1),
    durationMin: Math.max(1, Math.round(route.duration / 60)),
  };
}

export default function RideMap({
  pickupAddress = '',
  dropoffAddress = '',
  driverCoords = null,
  pickupCoords = null,
  dropoffCoords = null,
  rideStatus = null,
  height = '340px',
  className = '',
  showControls = true
}) {
  const mapContainerRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const [geocodedPickup, setGeocodedPickup] = useState(null);
  const [geocodedDropoff, setGeocodedDropoff] = useState(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [currentFocus, setCurrentFocus] = useState(null);
  const [routeInfo, setRouteInfo] = useState(null); // { distanceKm, durationMin }
  const [osrmTripPath, setOsrmTripPath] = useState(null);
  const [osrmDriverPath, setOsrmDriverPath] = useState(null);

  const pCoordsRef = useRef(null);
  const dCoordsRef = useRef(null);
  const dvrCoordsRef = useRef(null);
  const boundsPointsRef = useRef([]);
  const lastOsrmTripKeyRef = useRef('');
  const lastOsrmDriverKeyRef = useRef('');

  const pickupMarkerRef = useRef(null);
  const dropoffMarkerRef = useRef(null);
  const driverMarkerRef = useRef(null);
  const routeLineRef = useRef(null);
  const driverLineRef = useRef(null);

  const hasInitialFittedRef = useRef(false);
  const userManualFocusRef = useRef(null);

  const [activePoints, setActivePoints] = useState({
    hasDriver: false,
    hasPickup: false,
    hasDropoff: false,
    totalPoints: 0
  });

  // Geocode addresses only when explicit coordinates are missing
  useEffect(() => {
    let isMounted = true;

    async function geocodeAddress(address, isPickup) {
      if (!address || typeof address !== 'string') return;
      const staticCoords = resolveKnownOrExtractedCoords(address);
      if (staticCoords) {
        if (isPickup) setGeocodedPickup(staticCoords);
        else setGeocodedDropoff(staticCoords);
        return;
      }

      try {
        const cleanQuery = address.replace(/[()]/g, '').trim();
        if (cleanQuery.length < 3) return;
        const res = await fetch(
          `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(cleanQuery)}&limit=1`,
          { headers: { 'Accept-Language': 'ar,en' } }
        );
        const data = await res.json();
        if (isMounted && data && data.length > 0) {
          const coords = [parseFloat(data[0].lat), parseFloat(data[0].lon)];
          if (isPickup) setGeocodedPickup(coords);
          else setGeocodedDropoff(coords);
        }
      } catch (_) {}
    }

    if (!isValidCoordPair(pickupCoords)) {
      geocodeAddress(pickupAddress, true);
    }
    if (!isValidCoordPair(dropoffCoords)) {
      geocodeAddress(dropoffAddress, false);
    }

    return () => {
      isMounted = false;
    };
  }, [pickupAddress, dropoffAddress, pickupCoords, dropoffCoords]);

  // Fetch real OSRM road route & ETA whenever endpoints change (~100m rounded key)
  useEffect(() => {
    const pCoords = isValidCoordPair(pickupCoords)
      ? pickupCoords
      : geocodedPickup || resolveKnownOrExtractedCoords(pickupAddress);
    const dCoords = isValidCoordPair(dropoffCoords)
      ? dropoffCoords
      : geocodedDropoff || resolveKnownOrExtractedCoords(dropoffAddress);
    const validDriverCoords = isValidCoordPair(driverCoords) ? driverCoords : null;

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 6000);

    async function loadOsrmRoutes() {
      // 1. Pickup -> Dropoff route
      if (pCoords && dCoords) {
        const tripKey = `${pCoords[0].toFixed(3)},${pCoords[1].toFixed(3)}->${dCoords[0].toFixed(3)},${dCoords[1].toFixed(3)}`;
        if (tripKey !== lastOsrmTripKeyRef.current) {
          lastOsrmTripKeyRef.current = tripKey;
          try {
            const res = await fetchOsrmRoute(pCoords, dCoords, controller.signal);
            if (res) {
              setOsrmTripPath(res.latlngs);
              if (!validDriverCoords) {
                setRouteInfo({ distanceKm: res.distanceKm, durationMin: res.durationMin });
              }
            }
          } catch (_) {}
        }
      }

      // 2. Driver -> Active Target (Pickup or Dropoff if in_transit)
      const targetPoint = rideStatus === 'in_transit' && dCoords ? dCoords : pCoords;
      if (validDriverCoords && targetPoint) {
        const dvrKey = `${validDriverCoords[0].toFixed(3)},${validDriverCoords[1].toFixed(3)}->${targetPoint[0].toFixed(3)},${targetPoint[1].toFixed(3)}`;
        if (dvrKey !== lastOsrmDriverKeyRef.current) {
          lastOsrmDriverKeyRef.current = dvrKey;
          try {
            const res = await fetchOsrmRoute(validDriverCoords, targetPoint, controller.signal);
            if (res) {
              setOsrmDriverPath(res.latlngs);
              setRouteInfo({ distanceKm: res.distanceKm, durationMin: res.durationMin });
            }
          } catch (_) {}
        }
      }
    }

    loadOsrmRoutes();

    return () => {
      clearTimeout(timeoutId);
      controller.abort();
    };
  }, [pickupAddress, dropoffAddress, driverCoords, pickupCoords, dropoffCoords, geocodedPickup, geocodedDropoff, rideStatus]);

  // Handle fullscreen resize
  useEffect(() => {
    document.body.style.overflow = isFullscreen ? 'hidden' : '';

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') setIsFullscreen(false);
    };
    window.addEventListener('keydown', handleKeyDown);

    const handleResize = () => {
      const map = mapInstanceRef.current;
      if (map && map._mapPane && mapContainerRef.current) {
        try {
          map.invalidateSize();
          if (boundsPointsRef.current.length > 1) {
            map.fitBounds(L.latLngBounds(boundsPointsRef.current), { padding: [50, 50], maxZoom: 16 });
          }
        } catch (_) {}
      }
    };

    const t1 = setTimeout(handleResize, 100);
    const t2 = setTimeout(handleResize, 350);

    return () => {
      document.body.style.overflow = '';
      window.removeEventListener('keydown', handleKeyDown);
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [isFullscreen]);

  // Update markers & polylines smoothly without destroying existing layers
  useEffect(() => {
    if (!mapContainerRef.current) return;

    const pCoords = isValidCoordPair(pickupCoords)
      ? pickupCoords
      : geocodedPickup || resolveKnownOrExtractedCoords(pickupAddress);
    const dCoords = isValidCoordPair(dropoffCoords)
      ? dropoffCoords
      : geocodedDropoff || resolveKnownOrExtractedCoords(dropoffAddress);
    const validDriverCoords = isValidCoordPair(driverCoords) ? driverCoords : null;

    pCoordsRef.current = pCoords;
    dCoordsRef.current = dCoords;
    dvrCoordsRef.current = validDriverCoords;

    const initialCenter = validDriverCoords || pCoords || dCoords || [21.4225, 39.8262];

    if (!mapInstanceRef.current) {
      const map = L.map(mapContainerRef.current, {
        zoomControl: false,
        attributionControl: false
      }).setView(initialCenter, 14);

      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19
      }).addTo(map);

      L.control.zoom({ position: 'topleft' }).addTo(map);

      map.on('dragstart', () => {
        userManualFocusRef.current = 'custom';
        setCurrentFocus(null);
      });

      mapInstanceRef.current = map;
    }

    const map = mapInstanceRef.current;
    const boundsPoints = [];
    const safePickupLabel = escapeHtml(pickupAddress || 'الموقع الحالي للمعتمر');
    const safeDropoffLabel = escapeHtml(dropoffAddress || 'الوجهة المحددة');

    // 1. Pickup Marker
    if (pCoords) {
      const pickupPopupHtml = `
        <div dir="rtl" style="text-align: right; font-family: inherit; min-width: 170px;">
          <div style="font-weight: 900; color: #16a34a; font-size: 13px; margin-bottom: 3px;">📍 موقع المعتمر (الانطلاق)</div>
          <div style="font-size: 12px; color: #1f2937; font-weight: bold; line-height: 1.4;">${safePickupLabel}</div>
        </div>
      `;

      if (pickupMarkerRef.current) {
        pickupMarkerRef.current.setLatLng(pCoords);
        pickupMarkerRef.current.setPopupContent(pickupPopupHtml);
      } else {
        const pickupIcon = L.divIcon({
          className: 'custom-map-marker',
          html: `
            <div style="background-color: #16a34a; width: 40px; height: 40px; border-radius: 50%; display: flex; align-items: center; justify-content: center; box-shadow: 0 4px 14px rgba(22, 163, 74, 0.5); border: 3px solid #ffffff; position: relative;">
              <span style="color: white; font-size: 16px; font-weight: 900;">📍</span>
              <div style="position: absolute; inset: -6px; border: 2px solid #16a34a; border-radius: 50%; opacity: 0.6; animation: ping 2s cubic-bezier(0, 0, 0.2, 1) infinite;"></div>
            </div>
          `,
          iconSize: [40, 40],
          iconAnchor: [20, 20],
          popupAnchor: [0, -22]
        });

        const pMarker = L.marker(pCoords, { icon: pickupIcon })
          .addTo(map)
          .bindPopup(pickupPopupHtml, { autoPan: true, autoPanPadding: [30, 30] });

        pMarker.on('click', () => {
          userManualFocusRef.current = 'pickup';
          setCurrentFocus('pickup');
        });
        pickupMarkerRef.current = pMarker;
      }
      boundsPoints.push(pCoords);
    } else if (pickupMarkerRef.current) {
      map.removeLayer(pickupMarkerRef.current);
      pickupMarkerRef.current = null;
    }

    // 2. Dropoff Marker
    if (dCoords) {
      const dropoffPopupHtml = `
        <div dir="rtl" style="text-align: right; font-family: inherit; min-width: 170px;">
          <div style="font-weight: 900; color: #dc2626; font-size: 13px; margin-bottom: 3px;">🏁 وجهة الوصول (النزول)</div>
          <div style="font-size: 12px; color: #1f2937; font-weight: bold; line-height: 1.4;">${safeDropoffLabel}</div>
        </div>
      `;

      if (dropoffMarkerRef.current) {
        dropoffMarkerRef.current.setLatLng(dCoords);
        dropoffMarkerRef.current.setPopupContent(dropoffPopupHtml);
      } else {
        const dropoffIcon = L.divIcon({
          className: 'custom-map-marker',
          html: `
            <div style="background-color: #dc2626; width: 40px; height: 40px; border-radius: 50%; display: flex; align-items: center; justify-content: center; box-shadow: 0 4px 14px rgba(220, 38, 38, 0.5); border: 3px solid #ffffff; position: relative;">
              <span style="color: white; font-size: 16px; font-weight: 900;">🏁</span>
            </div>
          `,
          iconSize: [40, 40],
          iconAnchor: [20, 20],
          popupAnchor: [0, -22]
        });

        const dMarker = L.marker(dCoords, { icon: dropoffIcon })
          .addTo(map)
          .bindPopup(dropoffPopupHtml, { autoPan: true, autoPanPadding: [30, 30] });

        dMarker.on('click', () => {
          userManualFocusRef.current = 'dropoff';
          setCurrentFocus('dropoff');
        });
        dropoffMarkerRef.current = dMarker;
      }
      boundsPoints.push(dCoords);
    } else if (dropoffMarkerRef.current) {
      map.removeLayer(dropoffMarkerRef.current);
      dropoffMarkerRef.current = null;
    }

    // 3. Driver Marker
    if (validDriverCoords) {
      if (driverMarkerRef.current) {
        driverMarkerRef.current.setLatLng(validDriverCoords);
      } else {
        const driverIcon = L.divIcon({
          className: 'custom-map-marker',
          html: `
            <div style="background-color: #ea580c; width: 46px; height: 46px; border-radius: 50%; display: flex; align-items: center; justify-content: center; box-shadow: 0 4px 16px rgba(234, 88, 12, 0.6); border: 3px solid #ffffff; position: relative;">
              <span style="font-size: 24px;">🚗</span>
              <div style="position: absolute; inset: -6px; border: 2px solid #ea580c; border-radius: 50%; opacity: 0.7; animation: ping 1.8s cubic-bezier(0, 0, 0.2, 1) infinite;"></div>
            </div>
          `,
          iconSize: [46, 46],
          iconAnchor: [23, 23],
          popupAnchor: [0, -25]
        });

        const dvrMarker = L.marker(validDriverCoords, { icon: driverIcon, zIndexOffset: 500 })
          .addTo(map)
          .bindPopup(`
            <div dir="rtl" style="text-align: right; font-family: inherit; min-width: 170px;">
              <div style="font-weight: 900; color: #ea580c; font-size: 13px; margin-bottom: 3px;">🚗 موقع السائق (GPS)</div>
              <div style="font-size: 11px; color: #4b5563; font-weight: bold;">يتم تحديث الموقع عند التحولات والتحديث</div>
            </div>
          `, { autoPan: true, autoPanPadding: [30, 30] });

        dvrMarker.on('click', () => {
          userManualFocusRef.current = 'driver';
          setCurrentFocus('driver');
        });
        driverMarkerRef.current = dvrMarker;
      }
      boundsPoints.push(validDriverCoords);
    } else if (driverMarkerRef.current) {
      map.removeLayer(driverMarkerRef.current);
      driverMarkerRef.current = null;
    }

    // 4. Pickup -> Dropoff Polyline (OSRM real road or fallback straight dashed)
    if (pCoords && dCoords) {
      const tripPts = osrmTripPath || [pCoords, dCoords];
      if (routeLineRef.current) {
        routeLineRef.current.setLatLngs(tripPts);
        routeLineRef.current.setStyle({ dashArray: osrmTripPath ? null : '8, 8' });
      } else {
        routeLineRef.current = L.polyline(tripPts, {
          color: '#ea580c',
          weight: 4,
          opacity: 0.75,
          dashArray: osrmTripPath ? null : '8, 8'
        }).addTo(map);
      }
    } else if (routeLineRef.current) {
      map.removeLayer(routeLineRef.current);
      routeLineRef.current = null;
    }

    // 5. Driver -> Target Polyline (OSRM real road or fallback)
    const targetPoint = rideStatus === 'in_transit' && dCoords ? dCoords : pCoords;
    const lineColor = rideStatus === 'in_transit' ? '#10b981' : '#2563eb';
    if (validDriverCoords && targetPoint) {
      const dvrPts = osrmDriverPath || [validDriverCoords, targetPoint];
      if (driverLineRef.current) {
        driverLineRef.current.setLatLngs(dvrPts);
        driverLineRef.current.setStyle({ color: lineColor, dashArray: osrmDriverPath ? null : '5, 5' });
      } else {
        driverLineRef.current = L.polyline(dvrPts, {
          color: lineColor,
          weight: 4,
          opacity: 0.9,
          dashArray: osrmDriverPath ? null : '5, 5'
        }).addTo(map);
      }
    } else if (driverLineRef.current) {
      map.removeLayer(driverLineRef.current);
      driverLineRef.current = null;
    }

    boundsPointsRef.current = boundsPoints;
    setActivePoints({
      hasDriver: !!validDriverCoords,
      hasPickup: !!pCoords,
      hasDropoff: !!dCoords,
      totalPoints: boundsPoints.length
    });

    if (!hasInitialFittedRef.current && boundsPoints.length > 0) {
      if (boundsPoints.length > 1) {
        map.fitBounds(L.latLngBounds(boundsPoints), { padding: [50, 50], maxZoom: 16 });
      } else {
        map.setView(boundsPoints[0], 16);
      }
      hasInitialFittedRef.current = true;
    } else if (userManualFocusRef.current === 'driver' && validDriverCoords) {
      try {
        map.panTo(validDriverCoords, { animate: true });
      } catch (_) {}
    }

    const invTimer = setTimeout(() => {
      const currentMap = mapInstanceRef.current;
      if (currentMap && currentMap._mapPane && mapContainerRef.current) {
        try {
          currentMap.invalidateSize();
        } catch (_) {}
      }
    }, 200);

    return () => {
      clearTimeout(invTimer);
    };
  }, [pickupAddress, dropoffAddress, driverCoords, pickupCoords, dropoffCoords, geocodedPickup, geocodedDropoff, rideStatus, osrmTripPath, osrmDriverPath]);

  useEffect(() => {
    return () => {
      if (mapInstanceRef.current) {
        try {
          mapInstanceRef.current.remove();
        } catch (_) {}
        mapInstanceRef.current = null;
      }
      pickupMarkerRef.current = null;
      dropoffMarkerRef.current = null;
      driverMarkerRef.current = null;
      routeLineRef.current = null;
      driverLineRef.current = null;
      hasInitialFittedRef.current = false;
    };
  }, []);

  const handleFocusDriver = () => {
    setCurrentFocus('driver');
    userManualFocusRef.current = 'driver';
    const map = mapInstanceRef.current;
    const coords = dvrCoordsRef.current;
    if (map && map._mapPane && coords) {
      try {
        map.setView(coords, 17, { animate: true });
        driverMarkerRef.current?.openPopup();
      } catch (_) {}
    }
  };

  const handleFocusPickup = () => {
    setCurrentFocus('pickup');
    userManualFocusRef.current = 'pickup';
    const map = mapInstanceRef.current;
    const coords = pCoordsRef.current;
    if (map && map._mapPane && coords) {
      try {
        map.setView(coords, 17, { animate: true });
        pickupMarkerRef.current?.openPopup();
      } catch (_) {}
    }
  };

  const handleFocusDropoff = () => {
    setCurrentFocus('dropoff');
    userManualFocusRef.current = 'dropoff';
    const map = mapInstanceRef.current;
    const coords = dCoordsRef.current;
    if (map && map._mapPane && coords) {
      try {
        map.setView(coords, 17, { animate: true });
        dropoffMarkerRef.current?.openPopup();
      } catch (_) {}
    }
  };

  const handleFitAll = () => {
    setCurrentFocus('all');
    userManualFocusRef.current = 'all';
    const map = mapInstanceRef.current;
    if (map && map._mapPane && boundsPointsRef.current.length > 0) {
      try {
        map.closePopup();
        if (boundsPointsRef.current.length === 1) {
          map.setView(boundsPointsRef.current[0], 15, { animate: true });
        } else {
          map.fitBounds(L.latLngBounds(boundsPointsRef.current), { padding: [50, 50], maxZoom: 16 });
        }
      } catch (_) {}
    }
  };

  return (
    <div
      className={isFullscreen
        ? 'fixed inset-0 z-[99999] h-screen w-screen bg-white'
        : `relative w-full rounded-3xl overflow-hidden border border-orange-200 shadow-md z-0 ${className}`
      }
      style={{ height: isFullscreen ? '100vh' : height }}
    >
      <div ref={mapContainerRef} className="w-full h-full" />

      {isFullscreen ? (
        <div className="absolute top-3 left-3 right-3 z-[500] flex items-center justify-between pointer-events-none">
          <button
            type="button"
            onClick={() => setIsFullscreen(false)}
            className="pointer-events-auto bg-red-600 hover:bg-red-700 active:scale-95 text-white px-4 py-2 rounded-full text-xs sm:text-sm font-black shadow-xl flex items-center gap-2 transition"
          >
            <span>✕</span>
            <span>تصغير الخريطة (رجوع)</span>
          </button>

          <div className="pointer-events-auto bg-white/95 backdrop-blur px-3.5 py-1.5 rounded-full text-xs font-black text-gray-800 shadow-lg border border-gray-200 flex items-center gap-2">
            <span className={`w-2.5 h-2.5 rounded-full ${activePoints.hasDriver ? 'bg-orange-500 animate-pulse' : 'bg-green-500'}`}></span>
            <span>{routeInfo ? `🛣️ ${routeInfo.distanceKm} كم • ⏱️ ${routeInfo.durationMin} د` : activePoints.hasDriver ? '🚗 موقع السائق' : '📍 مسار الرحلة'}</span>
          </div>
        </div>
      ) : (
        <>
          <button
            type="button"
            onClick={() => setIsFullscreen(true)}
            className="absolute top-3 left-14 z-[400] bg-orange-600 hover:bg-orange-700 active:scale-95 text-white px-3.5 py-1.5 rounded-full text-xs font-black shadow-lg flex items-center gap-1.5 transition"
            title="تكبير الخريطة للشاشة كاملة"
          >
            <span className="text-sm">⛶</span>
            <span>تكبير الخريطة</span>
          </button>

          <div className="absolute top-3 right-3 z-[400] bg-white/95 backdrop-blur px-3 py-1.5 rounded-full text-xs font-black text-gray-800 shadow-sm border border-gray-100 flex items-center gap-1.5">
            <span className={`w-2.5 h-2.5 rounded-full ${activePoints.hasDriver ? 'bg-orange-500 animate-pulse' : 'bg-green-500'}`}></span>
            {routeInfo ? `🛣️ ${routeInfo.distanceKm} كم • ⏱️ ${routeInfo.durationMin} دقيقة` : activePoints.hasDriver ? '🚗 موقع السائق' : '📍 المسار'}
          </div>
        </>
      )}

      {showControls && (
        <div className="absolute bottom-3 right-3 left-3 sm:left-auto z-[400] flex flex-wrap gap-1.5 bg-white/95 backdrop-blur-md p-1.5 rounded-2xl shadow-xl border border-gray-200/80">
          {activePoints.hasDriver && (
            <button
              type="button"
              onClick={handleFocusDriver}
              className={`flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-black shadow-xs transition active:scale-95 ${
                currentFocus === 'driver'
                  ? 'bg-orange-500 text-white shadow-md ring-2 ring-orange-300'
                  : 'bg-orange-50 hover:bg-orange-100 text-orange-700'
              }`}
              title="الانتقال إلى موقع السائق"
            >
              <span>🚗</span>
              <span>موقع السائق</span>
              {currentFocus === 'driver' && <span className="text-[10px]">✓</span>}
            </button>
          )}

          {activePoints.hasPickup && (
            <button
              type="button"
              onClick={handleFocusPickup}
              className={`flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-black shadow-xs transition active:scale-95 ${
                currentFocus === 'pickup'
                  ? 'bg-green-600 text-white shadow-md ring-2 ring-green-300'
                  : 'bg-green-50 hover:bg-green-100 text-green-700'
              }`}
              title="الانتقال إلى موقع المعتمر"
            >
              <span>👤</span>
              <span>المعتمر</span>
              {currentFocus === 'pickup' && <span className="text-[10px]">✓</span>}
            </button>
          )}

          {activePoints.hasDropoff && (
            <button
              type="button"
              onClick={handleFocusDropoff}
              className={`flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-black shadow-xs transition active:scale-95 ${
                currentFocus === 'dropoff'
                  ? 'bg-red-600 text-white shadow-md ring-2 ring-red-300'
                  : 'bg-red-50 hover:bg-red-100 text-red-700'
              }`}
              title="الانتقال إلى وجهة النزول"
            >
              <span>🏁</span>
              <span>الوجهة</span>
              {currentFocus === 'dropoff' && <span className="text-[10px]">✓</span>}
            </button>
          )}

          {activePoints.totalPoints > 1 && (
            <button
              type="button"
              onClick={handleFitAll}
              className={`flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-black shadow-xs transition active:scale-95 ${
                currentFocus === 'all'
                  ? 'bg-gray-800 text-white shadow-md ring-2 ring-gray-400'
                  : 'bg-gray-100 hover:bg-gray-200 text-gray-800'
              }`}
              title="عرض كامل المسار والنقاط"
            >
              <span>🗺️</span>
              <span>كامل المسار</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setIsFullscreen(!isFullscreen)}
            className={`flex-1 sm:flex-initial flex items-center justify-center gap-1 px-3 py-1.5 rounded-xl text-xs font-black shadow-xs transition active:scale-95 ${
              isFullscreen
                ? 'bg-red-50 hover:bg-red-100 text-red-600'
                : 'bg-orange-50 hover:bg-orange-100 text-orange-700'
            }`}
            title={isFullscreen ? 'تصغير الخريطة' : 'تكبير الخريطة'}
          >
            {isFullscreen ? '✕ تصغير' : '⛶ تكبير'}
          </button>
        </div>
      )}
    </div>
  );
}
