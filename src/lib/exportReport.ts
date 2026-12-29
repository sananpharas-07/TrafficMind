import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type {
  DashboardStats,
  TrafficAnalysisRecord,
  TrafficIncidentRecord,
} from '../types/traffic';

function csvCell(value: string | number | null | undefined): string {
  const raw = value === null || value === undefined ? '' : String(value);
  // Prevent spreadsheet formula injection on untrusted text values
  const safe =
    typeof value === 'string' && /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replaceAll('"', '""')}"`;
}

function formatDateStamp(): string {
  return new Date().toISOString().slice(0, 10);
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function formatTimestamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
}

export function exportAnalyticsCsv(
  stats: DashboardStats | null,
  history: TrafficAnalysisRecord[],
  incidents: TrafficIncidentRecord[]
): void {
  const lines: string[] = [];
  const generatedAt = new Date().toISOString();

  lines.push(['TrafficMind Analytics Report', generatedAt].map(csvCell).join(','));
  lines.push('');

  lines.push(['Section', 'Metric', 'Value'].map(csvCell).join(','));
  lines.push(['Summary', 'Total Analyses', stats?.total_analyses ?? history.length].map(csvCell).join(','));
  lines.push(['Summary', 'Total Vehicles Detected', stats?.total_vehicles_detected ?? 0].map(csvCell).join(','));
  lines.push(['Summary', 'Average Vehicles Per Scan', stats?.average_vehicle_count ?? 0].map(csvCell).join(','));
  lines.push(['Summary', 'Current Congestion Level', stats?.current_congestion_level ?? 'No Data'].map(csvCell).join(','));
  lines.push(['Summary', 'Current Congestion %', stats?.current_congestion_percentage ?? 0].map(csvCell).join(','));
  lines.push(['Summary', 'Current Density %', stats?.current_density ?? 0].map(csvCell).join(','));
  lines.push(['Summary', 'Road Condition Status', stats?.road_condition_status ?? 'N/A'].map(csvCell).join(','));
  lines.push(['Summary', 'Traffic Flow Status', stats?.traffic_flow_status ?? 'N/A'].map(csvCell).join(','));
  lines.push(['Summary', 'Active Incidents', stats?.active_incidents ?? 0].map(csvCell).join(','));
  lines.push(['Summary', 'Total Incidents', stats?.total_incidents ?? incidents.length].map(csvCell).join(','));
  lines.push('');

  lines.push(['Vehicle Class', 'Detected Count'].map(csvCell).join(','));
  lines.push(['Cars', stats?.vehicle_distribution.car ?? 0].map(csvCell).join(','));
  lines.push(['Buses', stats?.vehicle_distribution.bus ?? 0].map(csvCell).join(','));
  lines.push(['Trucks', stats?.vehicle_distribution.truck ?? 0].map(csvCell).join(','));
  lines.push(['Motorcycles', stats?.vehicle_distribution.motorcycle ?? 0].map(csvCell).join(','));
  lines.push(['Bicycles', stats?.vehicle_distribution.bicycle ?? 0].map(csvCell).join(','));
  lines.push('');

  lines.push(['Congestion Level', 'Analysis Count'].map(csvCell).join(','));
  lines.push(['Low', stats?.congestion_breakdown.Low ?? 0].map(csvCell).join(','));
  lines.push(['Moderate', stats?.congestion_breakdown.Moderate ?? 0].map(csvCell).join(','));
  lines.push(['Heavy', stats?.congestion_breakdown.Heavy ?? 0].map(csvCell).join(','));
  lines.push(['Critical', stats?.congestion_breakdown.Critical ?? 0].map(csvCell).join(','));
  lines.push('');

  lines.push(['Historical Traffic Analyses'].map(csvCell).join(','));
  lines.push(
    [
      'ID',
      'Camera Location',
      'Source Name',
      'Source Type',
      'Total Vehicles',
      'Cars',
      'Buses',
      'Trucks',
      'Motorcycles',
      'Bicycles',
      'Density %',
      'Congestion %',
      'Congestion Level',
      'Road Condition',
      'Traffic Flow',
      'Engine',
      'Processing ms',
      'Recorded At',
    ]
      .map(csvCell)
      .join(',')
  );

  for (const row of history) {
    lines.push(
      [
        row.id,
        row.camera_location,
        row.source_name,
        row.source_type,
        row.total_vehicles,
        row.cars,
        row.buses,
        row.trucks,
        row.motorcycles,
        row.bicycles,
        row.density_score.toFixed(1),
        Math.round(row.congestion_percentage),
        row.congestion_level,
        row.road_condition_status,
        row.traffic_flow_status,
        row.analysis_engine,
        row.processing_ms,
        formatTimestamp(row.created_at),
      ]
        .map(csvCell)
        .join(',')
    );
  }

  lines.push('');
  lines.push(['Incident History'].map(csvCell).join(','));
  lines.push(
    [
      'ID',
      'Analysis ID',
      'Category',
      'Severity',
      'Confidence %',
      'Affected Road',
      'Status',
      'Detected At',
      'Description',
      'Suggested Response',
    ]
      .map(csvCell)
      .join(',')
  );

  for (const inc of incidents) {
    lines.push(
      [
        inc.id,
        inc.analysis_id,
        inc.category,
        inc.severity,
        Math.round(inc.confidence * 100),
        inc.affected_road,
        inc.status,
        formatTimestamp(inc.detected_at),
        inc.description,
        inc.suggested_response,
      ]
        .map(csvCell)
        .join(',')
    );
  }

  const blob = new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  triggerDownload(blob, `trafficmind-analytics-${formatDateStamp()}.csv`);
}

export function exportAnalyticsPdf(
  stats: DashboardStats | null,
  history: TrafficAnalysisRecord[],
  incidents: TrafficIncidentRecord[]
): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 40;

  // Header Banner
  doc.setFillColor(6, 13, 31);
  doc.rect(0, 0, pageWidth, 82, 'F');
  doc.setFillColor(6, 182, 212);
  doc.rect(0, 82, pageWidth, 3, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(20);
  doc.text('TrafficMind — Analytics Report', margin, 38);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(148, 163, 184);
  doc.text(
    `Generated: ${formatTimestamp(new Date().toISOString())}  ·  Engine: ${
      stats?.active_engine ?? 'Server CV'
    }`,
    margin,
    58
  );

  // Executive KPI Summary Table
  let y = 110;
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text('Executive Summary', margin, y);

  autoTable(doc, {
    startY: y + 10,
    margin: { left: margin, right: margin },
    theme: 'grid',
    styles: { fontSize: 9, cellPadding: 6, textColor: [30, 41, 59] },
    headStyles: { fillColor: [11, 21, 43], textColor: [255, 255, 255], fontStyle: 'bold' },
    head: [['Metric', 'Value', 'Metric', 'Value']],
    body: [
      [
        'Total Analyses',
        String(stats?.total_analyses ?? history.length),
        'Current Congestion',
        `${stats?.current_congestion_level ?? 'No Data'} (${
          stats?.current_congestion_percentage ?? 0
        }%)`,
      ],
      [
        'Total Vehicles Detected',
        String(stats?.total_vehicles_detected ?? 0),
        'Current Density',
        `${stats?.current_density ?? 0}%`,
      ],
      [
        'Avg Vehicles / Scan',
        String(stats?.average_vehicle_count ?? 0),
        'Active / Total Incidents',
        `${stats?.active_incidents ?? 0} / ${stats?.total_incidents ?? incidents.length}`,
      ],
      [
        'Road Condition',
        stats?.road_condition_status ?? 'Awaiting Analysis',
        'Traffic Flow Status',
        stats?.traffic_flow_status ?? 'No Active Scan',
      ],
    ],
  });

  const afterSummary = (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 220;

  // Vehicle Class Distribution + Congestion Breakdown
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text('Vehicle Distribution & Congestion Breakdown', margin, afterSummary + 28);

  autoTable(doc, {
    startY: afterSummary + 38,
    margin: { left: margin, right: pageWidth / 2 + 8 },
    theme: 'striped',
    styles: { fontSize: 9, cellPadding: 5 },
    headStyles: { fillColor: [14, 116, 144], textColor: [255, 255, 255] },
    head: [['Vehicle Class', 'Detected']],
    body: [
      ['Cars', String(stats?.vehicle_distribution.car ?? 0)],
      ['Trucks', String(stats?.vehicle_distribution.truck ?? 0)],
      ['Buses', String(stats?.vehicle_distribution.bus ?? 0)],
      ['Motorcycles', String(stats?.vehicle_distribution.motorcycle ?? 0)],
      ['Bicycles', String(stats?.vehicle_distribution.bicycle ?? 0)],
    ],
  });

  const leftFinalY = (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 360;

  autoTable(doc, {
    startY: afterSummary + 38,
    margin: { left: pageWidth / 2 + 8, right: margin },
    theme: 'striped',
    styles: { fontSize: 9, cellPadding: 5 },
    headStyles: { fillColor: [30, 58, 138], textColor: [255, 255, 255] },
    head: [['Congestion Level', 'Scans']],
    body: [
      ['Low', String(stats?.congestion_breakdown.Low ?? 0)],
      ['Moderate', String(stats?.congestion_breakdown.Moderate ?? 0)],
      ['Heavy', String(stats?.congestion_breakdown.Heavy ?? 0)],
      ['Critical', String(stats?.congestion_breakdown.Critical ?? 0)],
    ],
  });

  const rightFinalY = (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 360;
  y = Math.max(leftFinalY, rightFinalY) + 28;

  // Historical Analyses Table
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text(`Historical Traffic Analyses (${history.length})`, margin, y);

  autoTable(doc, {
    startY: y + 10,
    margin: { left: margin, right: margin },
    theme: 'striped',
    styles: { fontSize: 7.5, cellPadding: 4, overflow: 'linebreak' },
    headStyles: { fillColor: [11, 21, 43], textColor: [255, 255, 255] },
    head: [['Location', 'Source', 'Level', 'Vehicles', 'Density', 'Recorded']],
    body:
      history.length > 0
        ? history.map((row) => [
            row.camera_location,
            row.source_type,
            `${row.congestion_level} (${Math.round(row.congestion_percentage)}%)`,
            String(row.total_vehicles),
            `${row.density_score.toFixed(1)}%`,
            formatTimestamp(row.created_at),
          ])
        : [['No analysis records stored yet.', '-', '-', '-', '-', '-']],
  });

  const afterHistory = (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y + 60;
  if (afterHistory > 680) {
    doc.addPage();
    y = 50;
  } else {
    y = afterHistory + 28;
  }

  // Incidents Table
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text(`Incident History (${incidents.length})`, margin, y);

  autoTable(doc, {
    startY: y + 10,
    margin: { left: margin, right: margin },
    theme: 'striped',
    styles: { fontSize: 7.5, cellPadding: 4, overflow: 'linebreak' },
    headStyles: { fillColor: [153, 27, 27], textColor: [255, 255, 255] },
    head: [['Category', 'Severity', 'Conf.', 'Road / Camera', 'Status', 'Detected']],
    body:
      incidents.length > 0
        ? incidents.map((inc) => [
            inc.category,
            inc.severity,
            `${Math.round(inc.confidence * 100)}%`,
            inc.affected_road,
            inc.status,
            formatTimestamp(inc.detected_at),
          ])
        : [['No unusual road incidents recorded.', '-', '-', '-', '-', '-']],
  });

  // Page numbering footer across all pages
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    const h = doc.internal.pageSize.getHeight();
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `TrafficMind Intelligent Traffic Management  ·  Page ${p} of ${totalPages}`,
      margin,
      h - 20
    );
  }

  doc.save(`trafficmind-analytics-${formatDateStamp()}.pdf`);
}
