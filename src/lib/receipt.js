import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';
import { dzdToSar } from './currency';

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export async function downloadTripReceiptPdf(trip, pilgrimName, sarToDzdRate = 65) {
  if (!trip) return;

  const container = document.createElement('div');
  container.style.position = 'fixed';
  container.style.left = '-9999px';
  container.style.top = '0';
  container.style.width = '560px';
  container.style.background = '#ffffff';
  container.style.color = '#111827';
  container.style.fontFamily = 'Tajawal, Arial, sans-serif';
  container.style.direction = 'rtl';
  container.style.padding = '32px';

  const tripDate = trip.created_at
    ? new Date(trip.created_at).toLocaleString('ar-DZ')
    : new Date().toLocaleString('ar-DZ');
  const driverName = trip.drivers?.users?.full_name || 'سائق معتمد في مزار';
  const payLabel = trip.payment_method === 'card' ? 'دفع إلكتروني (Chargily)' : 'دفع نقدي عند السائق';
  const payStatus = trip.payment_status === 'paid' ? 'مدفوع ومؤكد' : 'معلق';
  const sarAmount = dzdToSar(trip.total_amount, sarToDzdRate);

  container.innerHTML = `
    <div style="border: 2px solid #fed7aa; border-radius: 20px; padding: 28px; background: #fffaf5;">
      <div style="display:flex; justify-content:space-between; align-items:center; border-bottom: 2px dashed #fdba74; padding-bottom: 16px; margin-bottom: 20px;">
        <div style="display:flex; align-items:center; gap:12px;">
          <img src="/logo-circle.png" alt="مزار" style="width:48px;height:48px;border-radius:50%;object-fit:cover;" />
          <div>
            <h1 style="margin:0; font-size:28px; color:#ea580c; font-weight:900;">مزار للتوصيل</h1>
            <p style="margin:4px 0 0; font-size:12px; color:#6b7280;">إيصال رحلة رسمي — مكة والمدينة</p>
          </div>
        </div>
        <div style="text-align:left; font-size:12px; color:#4b5563;">
          <div style="font-weight:bold;">#${escapeHtml(String(trip.id || '').slice(0, 8))}</div>
          <div>${escapeHtml(tripDate)}</div>
        </div>
      </div>

      <div style="background:#ffffff; border-radius:14px; padding:16px; border:1px solid #f3f4f6; margin-bottom:16px; font-size:14px; line-height:1.9;">
        <div><strong>المعتمر:</strong> ${escapeHtml(pilgrimName || 'معتمر كريم')}</div>
        <div><strong>السائق:</strong> ${escapeHtml(driverName)}</div>
        <div><strong>نقطة الانطلاق:</strong> ${escapeHtml(trip.pickup_address)}</div>
        <div><strong>الوجهة:</strong> ${escapeHtml(trip.dropoff_address)}</div>
        <div><strong>طريقة الدفع:</strong> ${escapeHtml(payLabel)} (${escapeHtml(payStatus)})</div>
      </div>

      <div style="background:#ea580c; color:#ffffff; border-radius:14px; padding:16px; display:flex; justify-content:space-between; align-items:center;">
        <span style="font-size:15px; font-weight:bold;">المبلغ الإجمالي</span>
        <div style="text-align:left;">
          <div style="font-size:22px; font-weight:900;">${escapeHtml(trip.total_amount)} د.ج</div>
          <div style="font-size:12px; opacity:0.9;">≈ ${escapeHtml(sarAmount)} ريال سعودي</div>
        </div>
      </div>

      <p style="text-align:center; margin-top:18px; font-size:11px; color:#9ca3af;">
        شكراً لاستخدامكم منصة مزار — نتمنى لكم عمرة مقبولة وزيارة مباركة
      </p>
    </div>
  `;

  document.body.appendChild(container);
  try {
    const canvas = await html2canvas(container, { scale: 2, useCORS: true, backgroundColor: '#ffffff' });
    const imgData = canvas.toDataURL('image/png');
    const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const pageWidth = pdf.internal.pageSize.getWidth();
    const imgWidth = pageWidth - 20;
    const imgHeight = (canvas.height * imgWidth) / canvas.width;
    pdf.addImage(imgData, 'PNG', 10, 15, imgWidth, imgHeight);
    pdf.save(`mazar-receipt-${String(trip.id || 'trip').slice(0, 8)}.pdf`);
  } finally {
    document.body.removeChild(container);
  }
}
