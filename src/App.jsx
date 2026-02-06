import { useState, useCallback, useMemo } from "react";

const MONTHS_TH = ['','ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.'];

const REQUIRED_FIELDS = {
  stock_in: { label:'สินค้าซื้อเข้า (Stock In)', icon:'📥', color:'#10b981',
    keywords:[['วันที่','รับ'],['เลขที่','เอกสาร'],['รหัส','สินค้า'],['ชื่อ','สินค้า'],['จำนวน','รับ'],['ราคา','หน่วย']],
    fieldLabels:['วันที่รับสินค้า','เลขที่เอกสารซื้อ','รหัสสินค้า','ชื่อสินค้า','จำนวนรับ','ราคาต่อหน่วย'] },
  stock_out: { label:'สินค้าขายออก (Stock Out)', icon:'📤', color:'#f59e0b',
    keywords:[['วันที่','ขาย'],['เลขที่','บิล'],['รหัส','สินค้า'],['ชื่อ','สินค้า'],['จำนวน','ขาย']],
    fieldLabels:['วันที่ขาย','เลขที่บิลขาย','รหัสสินค้า','ชื่อสินค้า','จำนวนขาย'] },
  beginning_balance: { label:'ยอดยกมา (Beginning Balance)', icon:'📋', color:'#6366f1',
    keywords:[['รหัส','สินค้า'],['ชื่อ','สินค้า'],['ล็อต'],['วันที่','ซื้อ'],['จำนวน','คงเหลือ'],['ต้นทุน','หน่วย']],
    fieldLabels:['รหัสสินค้า','ชื่อสินค้า','ล็อตที่','วันที่ซื้อเข้าล็อต','จำนวนคงเหลือ','ต้นทุนต่อหน่วย'] },
  adjustments: { label:'ปรับปรุงสต็อก (Adjustments)', icon:'🔧', color:'#ef4444',
    keywords:[['วันที่'],['เลขที่','เอกสาร'],['ประเภท','รายการ'],['รหัส','สินค้า'],['จำนวน'],['เหตุผล']],
    fieldLabels:['วันที่','เลขที่เอกสาร','ประเภทรายการ','รหัสสินค้า','จำนวน','เหตุผล/หมายเหตุ'] }
};

function findCol(cols, kws) {
  return cols.find(c => { const n = c.replace(/[\s\n\r*()\/]/g,'').toLowerCase(); return kws.every(k => n.includes(k.toLowerCase())); });
}
function findMatchedField(cols, kwSets) {
  return kwSets.map(ks => cols.some(c => { const n = c.replace(/[\s\n\r*()\/]/g,'').toLowerCase(); return ks.every(k => n.includes(k.toLowerCase())); }));
}
function fmt(n, d=2) { return n==null||isNaN(n)?'-':Number(n).toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d}); }
function parseDate(d) {
  if (!d) return '0000-00-00';
  const s = String(d), m = s.match(/(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
  if (m) { const y = +m[3] > 2500 ? +m[3]-543 : +m[3]; return `${y}-${m[2].padStart(2,'0')}-${m[1].padStart(2,'0')}`; }
  return s;
}

// ============ FIFO ENGINE ============
function runFIFO(bb, si, so) {
  const lots = {}, names = {};
  const addLot = (sku, name, date, doc, qty, cost, src) => {
    if (!sku || qty <= 0) return;
    if (!lots[sku]) lots[sku] = [];
    names[sku] = name || names[sku] || sku;
    lots[sku].push({ date: parseDate(date), doc: doc||'N/A', qty, remaining: qty, cost: +cost||0, source: src });
  };

  // Beginning Balance
  if (bb?.length) {
    const c = Object.keys(bb[0]);
    const [sk,nm,dt,dc,qt,ct] = [findCol(c,['รหัส','สินค้า'])||findCol(c,['รหัส']), findCol(c,['ชื่อ','สินค้า'])||findCol(c,['ชื่อ']),
      findCol(c,['วันที่','ซื้อ'])||findCol(c,['วันที่']), findCol(c,['เลขที่']), findCol(c,['จำนวน','คงเหลือ'])||findCol(c,['จำนวน']),
      findCol(c,['ต้นทุน','หน่วย'])||findCol(c,['ต้นทุน'])||findCol(c,['ราคา'])];
    bb.forEach(r => addLot(r[sk], r[nm], r[dt], r[dc]||'ยอดยกมา', +r[qt], r[ct], 'ยอดยกมา'));
  }
  // Stock In
  if (si?.length) {
    const c = Object.keys(si[0]);
    const [sk,nm,dt,dc,qt,ct] = [findCol(c,['รหัส','สินค้า'])||findCol(c,['รหัส']), findCol(c,['ชื่อ','สินค้า'])||findCol(c,['ชื่อ']),
      findCol(c,['วันที่','รับ'])||findCol(c,['วันที่']), findCol(c,['เลขที่','เอกสาร'])||findCol(c,['เลขที่']),
      findCol(c,['จำนวน','รับ'])||findCol(c,['จำนวน']), findCol(c,['ราคา','หน่วย'])||findCol(c,['ราคา'])||findCol(c,['ต้นทุน'])];
    si.forEach(r => addLot(r[sk], r[nm], r[dt], r[dc], +r[qt], r[ct], 'ซื้อเข้า'));
  }
  Object.values(lots).forEach(arr => arr.sort((a,b) => a.date.localeCompare(b.date)));

  // Process Sales (FIFO)
  const cogs = [], errors = [];
  if (so?.length) {
    const c = Object.keys(so[0]);
    const [sk,dt,dc,qt,sp] = [findCol(c,['รหัส','สินค้า'])||findCol(c,['รหัส']), findCol(c,['วันที่','ขาย'])||findCol(c,['วันที่']),
      findCol(c,['เลขที่','บิล'])||findCol(c,['เลขที่']), findCol(c,['จำนวน','ขาย'])||findCol(c,['จำนวน']),
      findCol(c,['ราคา','ขาย'])||findCol(c,['ราคา'])];
    const sorted = [...so].sort((a,b) => parseDate(a[dt]).localeCompare(parseDate(b[dt])));
    sorted.forEach(r => {
      const sku = r[sk]; if (!sku) return;
      let need = +r[qt]||0; if (need<=0) return;
      const sell = +r[sp]||0, allocs = [];
      let tc = 0;
      for (const lot of (lots[sku]||[])) {
        if (need<=0) break; if (lot.remaining<=0) continue;
        const take = Math.min(lot.remaining, need);
        lot.remaining -= take; need -= take; tc += take*lot.cost;
        allocs.push({ lotDoc:lot.doc, lotDate:lot.date, lotCost:lot.cost, qty:take, sub:take*lot.cost });
      }
      if (need>0) errors.push({ sku, name:names[sku], doc:r[dc], date:r[dt], shortage:need });
      const origQ = +r[qt]||0;
      cogs.push({ date:r[dt], doc:r[dc]||'', sku, name:names[sku]||sku, qtySold:origQ, sellPrice:sell,
        sellTotal:origQ*sell, cogs:tc, gp:origQ*sell-tc, allocs, shortage:need>0?need:0 });
    });
  }

  // Ending Balance
  const eb = {};
  let [bQ,bV,iQ,iV,oQ,oC] = [0,0,0,0,0,0], endQ=0, endV=0;
  Object.entries(lots).forEach(([sku,arr]) => {
    const rem = arr.filter(l=>l.remaining>0);
    if (rem.length) {
      eb[sku] = { name:names[sku], lots:rem.map(l=>({doc:l.doc,date:l.date,remaining:l.remaining,cost:l.cost,value:l.remaining*l.cost,source:l.source})),
        tQ:rem.reduce((s,l)=>s+l.remaining,0), tV:rem.reduce((s,l)=>s+l.remaining*l.cost,0) };
      endQ+=eb[sku].tQ; endV+=eb[sku].tV;
    }
    arr.forEach(l=>{ if(l.source==='ยอดยกมา'){bQ+=l.qty;bV+=l.qty*l.cost;}else{iQ+=l.qty;iV+=l.qty*l.cost;} });
  });
  cogs.forEach(c=>{oQ+=c.qtySold;oC+=c.cogs;});
  const tSales=cogs.reduce((s,c)=>s+c.sellTotal,0), tGP=cogs.reduce((s,c)=>s+c.gp,0);
  return { cogs, eb, errors, names, sum:{bQ,bV,iQ,iV,oQ,oC,endQ,endV,tSales,tGP} };
}

export default function App() {
  const [tab, setTab] = useState('import');
  const [mo, setMo] = useState(12);
  const [yr, setYr] = useState(2567);
  const [imp, setImp] = useState({});
  const [val, setVal] = useState({});
  const [res, setRes] = useState(null);
  const [running, setRunning] = useState(false);
  const [search, setSearch] = useState('');
  const [dragO, setDragO] = useState(null);
  const [prev, setPrev] = useState(null);
  const [exporting, setExporting] = useState(false);

  const handleFile = useCallback(async (file, type) => {
    try {
      const X = await import('https://cdn.sheetjs.com/xlsx-0.20.0/package/xlsx.mjs');
      const wb = X.read(await file.arrayBuffer(), {type:'array',cellDates:true});
      const ws = wb.Sheets[wb.SheetNames[0]];
      const raw = X.utils.sheet_to_json(ws, {defval:'',header:1});
      let hIdx=0, hMax=0;
      const hk=['รหัส','วันที่','จำนวน','ชื่อ','เลขที่','ราคา','ต้นทุน','หน่วย','ล็อต','ประเภท'];
      for (let i=0;i<Math.min(10,raw.length);i++) {
        if (!Array.isArray(raw[i])) continue;
        const sc = raw[i].reduce((s,c)=>s+hk.filter(k=>String(c||'').includes(k)).length,0);
        if (sc>hMax){hMax=sc;hIdx=i;}
      }
      const json = X.utils.sheet_to_json(ws,{defval:'',range:hIdx});
      const sk=['รวม','สรุป','ทั้งหมด','total'];
      const clean = json.filter(r=>{const v=Object.values(r),ne=v.filter(x=>x!==''&&x!=null&&x!==0);
        if(ne.length<3)return false; if(sk.some(k=>v.some(x=>String(x||'').toLowerCase().includes(k))))return false; return true;});
      const cols=clean.length?Object.keys(clean[0]):[];
      const cfg=REQUIRED_FIELDS[type], match=findMatchedField(cols,cfg.keywords), miss=cfg.fieldLabels.filter((_,i)=>!match[i]);
      const w=miss.length>0?[`อาจขาดคอลัมน์: ${miss.join(', ')}`]:[];
      setImp(p=>({...p,[type]:{fileName:file.name,data:clean,rowCount:clean.length,columns:cols}}));
      setVal(p=>({...p,[type]:{status:w.length?'warning':'success',warnings:w,errors:[]}}));
      setRes(null);
    } catch(e) { setVal(p=>({...p,[type]:{status:'error',errors:[e.message],warnings:[]}})); }
  },[]);

  const canRun = imp.stock_in && imp.stock_out;
  const handleRun = useCallback(()=>{
    setRunning(true);
    setTimeout(()=>{
      setRes(runFIFO(imp.beginning_balance?.data, imp.stock_in?.data, imp.stock_out?.data));
      setRunning(false); setTab('result');
    },400);
  },[imp]);

  const handleExport = useCallback(async()=>{
    if(!res) return; setExporting(true);
    try {
      const X = await import('https://cdn.sheetjs.com/xlsx-0.20.0/package/xlsx.mjs');
      const wb = X.utils.book_new();
      X.utils.book_append_sheet(wb, X.utils.json_to_sheet(res.cogs.map(c=>({
        'วันที่ขาย':c.date,'บิลขาย':c.doc,'รหัสสินค้า':c.sku,'ชื่อสินค้า':c.name,'จำนวนขาย':c.qtySold,
        'ราคาขาย/หน่วย':c.sellPrice,'ยอดขาย':c.sellTotal,'ต้นทุนขาย COGS':c.cogs,'กำไรขั้นต้น':c.gp,
        'ตัดจากล็อต':c.allocs.map(a=>`${a.lotDoc}(${a.qty}×${a.lotCost})`).join(' + '),
        'ขาดสต็อก':c.shortage||''
      }))), 'COGS Detail');
      const ebRows=[]; Object.entries(res.eb).forEach(([sku,info])=>info.lots.forEach((l,i)=>ebRows.push({
        'รหัสสินค้า':sku,'ชื่อสินค้า':info.name,'ล็อตที่':i+1,'เอกสารซื้อ':l.doc,'วันที่ล็อต':l.date,
        'แหล่งที่มา':l.source,'คงเหลือ':l.remaining,'ต้นทุน/หน่วย':l.cost,'มูลค่า':l.value
      })));
      X.utils.book_append_sheet(wb, X.utils.json_to_sheet(ebRows), 'Ending Balance');
      const s=res.sum;
      X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet([
        ['สรุป FIFO — บริษัท วีนิก กรุ๊ป จำกัด'],[`งวด ${MONTHS_TH[mo]} ${yr}`],[],
        ['รายการ','จำนวน (ชิ้น)','มูลค่า (บาท)'],
        ['ยอดยกมา',s.bQ,s.bV],['ซื้อเข้า',s.iQ,s.iV],['ขายออก (COGS)',s.oQ,s.oC],['คงเหลือ',s.endQ,s.endV],
        [],['ยอดขายรวม','',s.tSales],['ต้นทุนขาย (COGS)','',s.oC],['กำไรขั้นต้น','',s.tGP],
        ['อัตรากำไรขั้นต้น','',s.tSales?((s.tGP/s.tSales)*100).toFixed(1)+'%':'N/A']
      ]), 'Summary');
      if (res.errors.length) X.utils.book_append_sheet(wb, X.utils.json_to_sheet(res.errors.map(e=>({
        'รหัสสินค้า':e.sku,'ชื่อสินค้า':e.name,'บิลขาย':e.doc,'วันที่':e.date,'จำนวนขาด':e.shortage
      }))), 'Stock Shortage');
      X.writeFile(wb, `FIFO_Report_${yr}_${mo}.xlsx`);
    } catch(e){console.error(e);} setExporting(false);
  },[res,yr,mo]);

  const ready = useMemo(()=>{let s=0;['stock_in','stock_out','beginning_balance','adjustments'].forEach(t=>{if(imp[t]&&val[t]?.status!=='error')s++;});return s;},[imp,val]);
  const tabs = [
    {id:'import',label:'1. Import ข้อมูล',icon:'📥'},
    {id:'fifo',label:'2. Run FIFO',icon:'⚙️',off:!canRun},
    {id:'result',label:'3. ผลลัพธ์ & Stock Card',icon:'📊',off:!res},
    {id:'export',label:'4. Export รายงาน',icon:'📤',off:!res},
  ];

  return (
    <div style={{minHeight:'100vh',background:'linear-gradient(135deg,#0c0c1d,#111827,#0c1222)',color:'#e2e8f0',fontFamily:"'Noto Sans Thai',-apple-system,sans-serif"}}>
      <link href="https://fonts.googleapis.com/css2?family=Noto+Sans+Thai:wght@300;400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet"/>
      {/* Header */}
      <div style={{background:'linear-gradient(to right,rgba(59,130,246,0.08),rgba(139,92,246,0.08))',borderBottom:'1px solid rgba(148,163,184,0.1)',padding:'14px 32px'}}>
        <div style={{maxWidth:1280,margin:'0 auto',display:'flex',justifyContent:'space-between',alignItems:'center',flexWrap:'wrap',gap:12}}>
          <div>
            <div style={{fontSize:10,color:'#64748b',letterSpacing:2,textTransform:'uppercase'}}>FIFO Stock Management System</div>
            <h1 style={{fontSize:20,fontWeight:700,color:'#f1f5f9',margin:0}}>ระบบตัดสต็อก FIFO & คำนวณต้นทุนขาย</h1>
            <div style={{fontSize:12,color:'#64748b'}}>บริษัท วีนิก กรุ๊ป จำกัด</div>
          </div>
          <div style={{display:'flex',gap:8,alignItems:'center'}}>
            <div style={{background:'rgba(30,41,59,0.8)',borderRadius:8,padding:'6px 12px',border:'1px solid rgba(148,163,184,0.15)',display:'flex',gap:6,alignItems:'center'}}>
              <span style={{fontSize:11,color:'#94a3b8'}}>งวด:</span>
              <select value={mo} onChange={e=>setMo(+e.target.value)} style={{background:'transparent',border:'none',color:'#f1f5f9',fontSize:13,fontWeight:600,cursor:'pointer',outline:'none'}}>{MONTHS_TH.slice(1).map((m,i)=><option key={i} value={i+1} style={{background:'#1e293b'}}>{m}</option>)}</select>
              <select value={yr} onChange={e=>setYr(+e.target.value)} style={{background:'transparent',border:'none',color:'#f1f5f9',fontSize:13,fontWeight:600,cursor:'pointer',outline:'none'}}>{[2566,2567,2568].map(y=><option key={y} value={y} style={{background:'#1e293b'}}>{y}</option>)}</select>
            </div>
            <Bd l="ข้อมูล" v={`${ready}/4`} c={ready===4?'#10b981':'#f59e0b'}/>{res&&<Bd l="FIFO" v="✓" c="#10b981"/>}
          </div>
        </div>
      </div>
      {/* Tabs */}
      <div style={{maxWidth:1280,margin:'0 auto',padding:'0 32px'}}>
        <div style={{display:'flex',gap:4,marginTop:16,marginBottom:20}}>
          {tabs.map(t=><button key={t.id} onClick={()=>!t.off&&setTab(t.id)} style={{padding:'8px 18px',fontSize:12,fontWeight:tab===t.id?600:400,background:tab===t.id?'rgba(59,130,246,0.15)':'transparent',border:tab===t.id?'1px solid rgba(59,130,246,0.3)':'1px solid transparent',borderRadius:8,color:t.off?'#334155':tab===t.id?'#60a5fa':'#94a3b8',cursor:t.off?'not-allowed':'pointer',fontFamily:'inherit',opacity:t.off?0.5:1}}>{t.icon} {t.label}</button>)}
        </div>

        {/* TAB 1: IMPORT */}
        {tab==='import'&&<div>
          <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:14,marginBottom:20}}>
            {Object.entries(REQUIRED_FIELDS).map(([t,cfg])=><ImpCard key={t} t={t} cfg={cfg} d={imp[t]} v={val[t]} drag={dragO===t}
              onFile={f=>handleFile(f,t)} onDO={()=>setDragO(t)} onDL={()=>setDragO(null)} onPrev={()=>setPrev(prev===t?null:t)} sp={prev===t}/>)}
          </div>
          {canRun&&<div style={{textAlign:'center',padding:20}}>
            <button onClick={handleRun} style={{padding:'14px 48px',fontSize:16,fontWeight:700,background:'white',border:'none',borderRadius:12,color:'#000',cursor:'pointer',fontFamily:'inherit',boxShadow:'0 4px 20px rgba(59,130,246,0.3)'}}>Run FIFO Simulation</button>
            <div style={{fontSize:12,color:'#64748b',marginTop:8}}>ประมวลผลตัดสต็อก FIFO + คำนวณต้นทุนขาย + สร้าง Stock Card</div>
          </div>}
        </div>}

        {/* TAB 2: FIFO */}
        {tab==='fifo'&&<div style={{textAlign:'center',padding:'50px 20px'}}>
          <div style={{fontSize:56,marginBottom:12}}>⚙️</div>
          <h2 style={{fontSize:20,fontWeight:700,color:'#f1f5f9',marginBottom:10}}>FIFO Simulation Engine</h2>
          <p style={{fontSize:13,color:'#94a3b8',maxWidth:580,margin:'0 auto 6px',lineHeight:1.7}}>
            ระบบนำ <strong style={{color:'#10b981'}}>ยอดยกมา + ซื้อเข้า</strong> เรียงตามวันที่ (ล็อตเก่าก่อน)
            → จับคู่กับ <strong style={{color:'#f59e0b'}}>รายการขาย</strong> → ตัดสต็อกจากล็อตเก่าสุด (FIFO)
            → คำนวณ <strong style={{color:'#fbbf24'}}>ต้นทุนขาย (COGS)</strong> ต่อบิล → สร้าง <strong style={{color:'#60a5fa'}}>Stock Card</strong>
          </p>
          <div style={{display:'flex',justifyContent:'center',gap:8,margin:'20px 0',fontSize:24}}>
            {['📋','→','📥','→','⚡','→','📊','→','📤'].map((x,i)=><span key={i} style={{color:i%2?'#334155':'#e2e8f0'}}>{x}</span>)}
          </div>
          <div style={{display:'flex',justifyContent:'center',gap:8,margin:'6px 0 24px',fontSize:10,color:'#64748b'}}>
            {['ยอดยกมา','','ซื้อเข้า','','FIFO ตัดสต็อก','','Stock Card','','Export'].map((x,i)=><span key={i} style={{minWidth:i%2?10:70}}>{x}</span>)}
          </div>
          <div style={{display:'flex',justifyContent:'center',gap:16,margin:'0 0 28px',flexWrap:'wrap'}}>
            {[{icon:'📋',l:'ยอดยกมา',n:imp.beginning_balance?.rowCount||0,u:'ล็อต'},{icon:'📥',l:'ซื้อเข้า',n:imp.stock_in?.rowCount||0,u:'รายการ'},{icon:'📤',l:'ขายออก',n:imp.stock_out?.rowCount||0,u:'รายการ'}].map((d,i)=>
              <div key={i} style={{background:'rgba(30,41,59,0.6)',borderRadius:10,padding:'12px 22px',border:'1px solid rgba(148,163,184,0.1)',textAlign:'center',minWidth:110}}>
                <div style={{fontSize:26}}>{d.icon}</div><div style={{fontSize:11,color:'#94a3b8'}}>{d.l}</div>
                <div style={{fontSize:20,fontWeight:700,color:'#f1f5f9'}}>{d.n.toLocaleString()}</div><div style={{fontSize:10,color:'#475569'}}>{d.u}</div>
              </div>)}
          </div>
          <button onClick={handleRun} disabled={running||!canRun} style={{padding:'16px 56px',fontSize:18,fontWeight:700,background:running?'#475569':'linear-gradient(135deg,#10b981,#059669)',border:'none',borderRadius:12,color:'#fff',cursor:running?'wait':'pointer',fontFamily:'inherit',boxShadow:'0 4px 24px rgba(16,185,129,0.3)'}}>
            {running?'⏳ กำลังประมวลผล...':'▶ เริ่ม FIFO Simulation'}
          </button>
          {res&&<div style={{marginTop:20,padding:14,background:'rgba(16,185,129,0.08)',borderRadius:10,border:'1px solid rgba(16,185,129,0.2)',color:'#6ee7b7',fontSize:14}}>✅ ประมวลผลเสร็จแล้ว! คลิกแท็บ "3. ผลลัพธ์ & Stock Card"</div>}
        </div>}

        {/* TAB 3: RESULTS */}
        {tab==='result'&&res&&<div>
          <div style={{display:'grid',gridTemplateColumns:'repeat(4,1fr)',gap:12,marginBottom:16}}>
            <SC l="ยอดยกมา" q={res.sum.bQ} v={res.sum.bV} c="#6366f1"/>
            <SC l="ซื้อเข้า" q={res.sum.iQ} v={res.sum.iV} c="#10b981"/>
            <SC l="ต้นทุนขาย (COGS)" q={res.sum.oQ} v={res.sum.oC} c="#f59e0b"/>
            <SC l="คงเหลือ (Ending)" q={res.sum.endQ} v={res.sum.endV} c="#3b82f6"/>
          </div>
          <div style={{display:'grid',gridTemplateColumns:'1fr 1fr 1fr',gap:12,marginBottom:16}}>
            <div style={{background:'rgba(30,41,59,0.6)',borderRadius:10,padding:14,border:'1px solid rgba(148,163,184,0.1)',textAlign:'center'}}>
              <div style={{fontSize:11,color:'#94a3b8'}}>ยอดขายรวม</div><div style={{fontSize:20,fontWeight:700,color:'#60a5fa'}}>{fmt(res.sum.tSales)}</div>
            </div>
            <div style={{background:'rgba(30,41,59,0.6)',borderRadius:10,padding:14,border:'1px solid rgba(148,163,184,0.1)',textAlign:'center'}}>
              <div style={{fontSize:11,color:'#94a3b8'}}>กำไรขั้นต้น</div><div style={{fontSize:20,fontWeight:700,color:res.sum.tGP>=0?'#10b981':'#ef4444'}}>{fmt(res.sum.tGP)}</div>
            </div>
            <div style={{background:'rgba(30,41,59,0.6)',borderRadius:10,padding:14,border:'1px solid rgba(148,163,184,0.1)',textAlign:'center'}}>
              <div style={{fontSize:11,color:'#94a3b8'}}>อัตรากำไรขั้นต้น</div><div style={{fontSize:20,fontWeight:700,color:'#fbbf24'}}>{res.sum.tSales?((res.sum.tGP/res.sum.tSales)*100).toFixed(1)+'%':'N/A'}</div>
            </div>
          </div>
          {res.errors.length>0&&<div style={{background:'rgba(239,68,68,0.08)',borderRadius:10,padding:12,border:'1px solid rgba(239,68,68,0.2)',marginBottom:14,fontSize:12}}>
            <strong style={{color:'#fca5a5'}}>⚠️ พบ {res.errors.length} รายการที่สต็อกไม่พอตัด</strong>
            <div style={{maxHeight:100,overflowY:'auto',marginTop:6}}>{res.errors.slice(0,8).map((e,i)=><div key={i} style={{fontSize:11,color:'#fca5a5',padding:'2px 0'}}>{e.date} | {e.sku} | บิล {e.doc} | ขาด {e.shortage} ชิ้น</div>)}</div>
          </div>}
          {/* COGS Table */}
          <div style={{background:'rgba(30,41,59,0.6)',borderRadius:12,border:'1px solid rgba(148,163,184,0.1)',marginBottom:16,overflow:'hidden'}}>
            <div style={{padding:'12px 16px',borderBottom:'1px solid rgba(148,163,184,0.06)',display:'flex',justifyContent:'space-between',alignItems:'center'}}>
              <h3 style={{fontSize:14,fontWeight:600,color:'#f1f5f9',margin:0}}>💰 ต้นทุนขาย FIFO Detail — ทุกบิลขาย พร้อมระบุล็อตที่ตัด</h3>
              <input value={search} onChange={e=>setSearch(e.target.value)} placeholder="🔍 ค้นหา SKU / ชื่อ..." style={{background:'rgba(15,23,42,0.6)',border:'1px solid rgba(148,163,184,0.15)',borderRadius:6,padding:'5px 10px',color:'#e2e8f0',fontSize:11,width:220,outline:'none',fontFamily:'inherit'}}/>
            </div>
            <div style={{maxHeight:380,overflowY:'auto',overflowX:'auto'}}>
              <table style={{width:'100%',borderCollapse:'collapse',fontSize:11,minWidth:900}}>
                <thead><tr style={{position:'sticky',top:0,background:'#1e293b',zIndex:1}}>
                  {['วันที่','บิลขาย','รหัส','ชื่อสินค้า','จน.','ราคาขาย','ยอดขาย','COGS (FIFO)','กำไร','📌 ตัดจากล็อต (เอกสาร × จำนวน @ ต้นทุน)'].map((h,i)=>
                    <th key={i} style={{padding:'6px 8px',color:'#94a3b8',fontWeight:500,textAlign:i>=4&&i<9?'right':'left',borderBottom:'2px solid #334155',whiteSpace:'nowrap',fontSize:10}}>{h}</th>)}
                </tr></thead>
                <tbody>{res.cogs.filter(c=>!search||c.sku.toLowerCase().includes(search.toLowerCase())||c.name.toLowerCase().includes(search.toLowerCase())).slice(0,300).map((c,i)=>
                  <tr key={i} style={{borderBottom:'1px solid rgba(148,163,184,0.04)'}}>
                    <td style={{padding:'4px 8px',whiteSpace:'nowrap',color:'#94a3b8',fontSize:10}}>{c.date}</td>
                    <td style={{padding:'4px 8px',fontFamily:'JetBrains Mono',fontSize:9,color:'#cbd5e1'}}>{c.doc}</td>
                    <td style={{padding:'4px 8px',fontFamily:'JetBrains Mono',fontSize:9,color:'#60a5fa'}}>{c.sku}</td>
                    <td style={{padding:'4px 8px',color:'#e2e8f0',maxWidth:160,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{c.name}</td>
                    <td style={{padding:'4px 8px',textAlign:'right'}}>{c.qtySold}</td>
                    <td style={{padding:'4px 8px',textAlign:'right',color:'#94a3b8'}}>{fmt(c.sellPrice)}</td>
                    <td style={{padding:'4px 8px',textAlign:'right'}}>{fmt(c.sellTotal)}</td>
                    <td style={{padding:'4px 8px',textAlign:'right',color:'#fbbf24',fontWeight:600}}>{fmt(c.cogs)}</td>
                    <td style={{padding:'4px 8px',textAlign:'right',color:c.gp>=0?'#10b981':'#ef4444',fontWeight:600}}>{fmt(c.gp)}</td>
                    <td style={{padding:'4px 8px',fontSize:9}}>{c.allocs.map((a,j)=>
                      <span key={j} style={{display:'inline-block',background:'rgba(59,130,246,0.1)',borderRadius:3,padding:'1px 4px',margin:'1px 2px',border:'1px solid rgba(59,130,246,0.15)',color:'#93c5fd'}}>
                        {a.lotDoc?.substring(0,14)} ×{a.qty} @{fmt(a.lotCost,0)}
                      </span>)}{c.shortage>0&&<span style={{color:'#ef4444',fontWeight:700}}> ❌ ขาด {c.shortage}</span>}
                    </td>
                  </tr>)}</tbody>
              </table>
            </div>
          </div>
          {/* Ending Balance */}
          <div style={{background:'rgba(30,41,59,0.6)',borderRadius:12,border:'1px solid rgba(148,163,184,0.1)',overflow:'hidden'}}>
            <div style={{padding:'12px 16px',borderBottom:'1px solid rgba(148,163,184,0.06)'}}>
              <h3 style={{fontSize:14,fontWeight:600,color:'#f1f5f9',margin:0}}>📦 สินค้าคงเหลือ (Ending Balance) — แยกรายล็อต เพื่อ Auditor พิสูจน์มูลค่า</h3>
              <div style={{fontSize:11,color:'#64748b',marginTop:2}}>แสดงว่าสินค้าที่เหลืออยู่แต่ละชิ้นมาจากล็อตไหน ซื้อเมื่อไหร่ ราคาเท่าไหร่</div>
            </div>
            <div style={{maxHeight:320,overflowY:'auto'}}>
              <table style={{width:'100%',borderCollapse:'collapse',fontSize:11}}>
                <thead><tr style={{position:'sticky',top:0,background:'#1e293b',zIndex:1}}>
                  {['รหัสสินค้า','ชื่อสินค้า','ล็อต','เอกสารซื้อ','วันที่ล็อต','ที่มา','คงเหลือ','ต้นทุน/หน่วย','มูลค่ารวม'].map((h,i)=>
                    <th key={i} style={{padding:'6px 8px',color:'#94a3b8',fontWeight:500,textAlign:i>=6?'right':'left',borderBottom:'2px solid #334155',whiteSpace:'nowrap',fontSize:10}}>{h}</th>)}
                </tr></thead>
                <tbody>{Object.entries(res.eb).filter(([sku,info])=>!search||sku.toLowerCase().includes(search.toLowerCase())||info.name.toLowerCase().includes(search.toLowerCase()))
                  .flatMap(([sku,info])=>info.lots.map((l,i)=>
                    <tr key={`${sku}-${i}`} style={{borderBottom:'1px solid rgba(148,163,184,0.04)',background:i===0?'rgba(59,130,246,0.03)':'transparent'}}>
                      <td style={{padding:'4px 8px',fontFamily:'JetBrains Mono',fontSize:9,color:'#60a5fa'}}>{i===0?sku:''}</td>
                      <td style={{padding:'4px 8px',color:'#e2e8f0'}}>{i===0?info.name:''}</td>
                      <td style={{padding:'4px 8px',textAlign:'center',color:'#94a3b8'}}>{i+1}</td>
                      <td style={{padding:'4px 8px',fontFamily:'JetBrains Mono',fontSize:9,color:'#cbd5e1'}}>{l.doc}</td>
                      <td style={{padding:'4px 8px',color:'#94a3b8',fontSize:10}}>{l.date}</td>
                      <td style={{padding:'4px 8px'}}><span style={{fontSize:9,padding:'1px 5px',borderRadius:4,background:l.source==='ยอดยกมา'?'rgba(99,102,241,0.15)':'rgba(16,185,129,0.15)',color:l.source==='ยอดยกมา'?'#a5b4fc':'#6ee7b7'}}>{l.source}</span></td>
                      <td style={{padding:'4px 8px',textAlign:'right',fontWeight:600}}>{l.remaining}</td>
                      <td style={{padding:'4px 8px',textAlign:'right',color:'#fbbf24'}}>{fmt(l.cost)}</td>
                      <td style={{padding:'4px 8px',textAlign:'right',fontWeight:600}}>{fmt(l.value)}</td>
                    </tr>))}</tbody>
              </table>
            </div>
          </div>
        </div>}

        {/* TAB 4: EXPORT */}
        {tab==='export'&&res&&<div style={{textAlign:'center',padding:'40px 20px'}}>
          <div style={{fontSize:56,marginBottom:12}}>📤</div>
          <h2 style={{fontSize:20,fontWeight:700,color:'#f1f5f9',marginBottom:6}}>Export รายงานสำหรับ Audit</h2>
          <p style={{fontSize:12,color:'#94a3b8',maxWidth:500,margin:'0 auto 24px'}}>ดาวน์โหลดไฟล์ Excel 4 sheets ครบทุกรายงาน พร้อมส่ง Auditor ได้ทันที</p>
          <div style={{display:'grid',gridTemplateColumns:'repeat(2,1fr)',gap:12,maxWidth:680,margin:'0 auto 24px'}}>
            {[{s:'COGS Detail',d:'ทุกบิลขาย + ต้นทุน FIFO + ระบุล็อตที่ตัด',i:'💰',n:res.cogs.length},
              {s:'Ending Balance',d:'สินค้าคงเหลือแยกรายล็อต + ต้นทุน + วันที่ซื้อ',i:'📦',n:Object.values(res.eb).reduce((s,e)=>s+e.lots.length,0)},
              {s:'Summary',d:'สรุป Beginning→In→Out(COGS)→Ending + กำไรขั้นต้น',i:'📊',n:1},
              {s:'Stock Shortage',d:'รายการที่สต็อกไม่พอ — ต้องตรวจสอบ',i:'⚠️',n:res.errors.length}
            ].map((x,i)=><div key={i} style={{background:'rgba(30,41,59,0.6)',borderRadius:10,padding:14,border:'1px solid rgba(148,163,184,0.1)',textAlign:'left'}}>
              <div style={{display:'flex',justifyContent:'space-between',marginBottom:4}}><span style={{fontSize:13,fontWeight:600,color:'#f1f5f9'}}>{x.i} {x.s}</span><span style={{fontSize:10,color:'#64748b'}}>{x.n} แถว</span></div>
              <div style={{fontSize:11,color:'#94a3b8',lineHeight:1.5}}>{x.d}</div>
            </div>)}
          </div>
          <button onClick={handleExport} disabled={exporting} style={{padding:'16px 48px',fontSize:16,fontWeight:700,background:exporting?'#475569':'linear-gradient(135deg,#10b981,#059669)',border:'none',borderRadius:12,color:'#fff',cursor:exporting?'wait':'pointer',fontFamily:'inherit',boxShadow:'0 4px 24px rgba(16,185,129,0.3)'}}>
            {exporting?'⏳ กำลังสร้างไฟล์...':'⬇ ดาวน์โหลด FIFO_Report_'+yr+'_'+mo+'.xlsx'}
          </button>
        </div>}
        <div style={{height:60}}/>
      </div>
    </div>
  );
}

function Bd({l,v,c}){return<div style={{background:`${c}15`,border:`1px solid ${c}33`,borderRadius:8,padding:'4px 10px',textAlign:'center'}}><div style={{fontSize:9,color:'#64748b'}}>{l}</div><div style={{fontSize:13,fontWeight:700,color:c}}>{v}</div></div>}
function SC({l,q,v,c}){return<div style={{background:'rgba(30,41,59,0.6)',borderRadius:10,padding:14,border:`1px solid ${c}22`}}><div style={{fontSize:11,color:'#94a3b8',marginBottom:4}}>{l}</div><div style={{fontSize:20,fontWeight:700,color:c}}>{fmt(v)}</div><div style={{fontSize:11,color:'#64748b'}}>{fmt(q,0)} ชิ้น</div></div>}
function ImpCard({t,cfg,d,v,drag,onFile,onDO,onDL,onPrev,sp}){const id=`f-${t}`;return(
  <div style={{background:'rgba(30,41,59,0.6)',borderRadius:12,border:drag?`2px dashed ${cfg.color}`:d?`1px solid ${cfg.color}44`:'1px solid rgba(148,163,184,0.1)',overflow:'hidden'}}>
    <div style={{padding:'10px 14px',display:'flex',justifyContent:'space-between',alignItems:'center',borderBottom:'1px solid rgba(148,163,184,0.06)'}}>
      <div style={{display:'flex',alignItems:'center',gap:8}}><span style={{fontSize:18}}>{cfg.icon}</span><div><div style={{fontSize:13,fontWeight:600,color:'#f1f5f9'}}>{cfg.label}</div><div style={{fontSize:10,color:'#64748b'}}>ฟิลด์: {cfg.fieldLabels.length} คอลัมน์</div></div></div>
      {d&&<span style={{fontSize:10,padding:'2px 8px',borderRadius:10,background:v?.status==='success'?'rgba(16,185,129,0.15)':v?.status==='warning'?'rgba(245,158,11,0.15)':'rgba(239,68,68,0.15)',color:v?.status==='success'?'#6ee7b7':v?.status==='warning'?'#fcd34d':'#fca5a5'}}>{v?.status==='success'?'✅ ผ่าน':v?.status==='warning'?'⚠️ คำเตือน':'❌ ปัญหา'}</span>}
    </div>
    <div onDragOver={e=>{e.preventDefault();onDO();}} onDragLeave={onDL} onDrop={e=>{e.preventDefault();onDL();const f=e.dataTransfer.files[0];if(f)onFile(f);}}
      onClick={()=>!d&&document.getElementById(id)?.click()} style={{padding:d?'8px 14px':'20px 14px',textAlign:'center',cursor:d?'default':'pointer',minHeight:d?'auto':70,display:'flex',flexDirection:'column',justifyContent:'center',alignItems:'center'}}>
      <input type="file" id={id} accept=".xlsx,.xls,.csv" onChange={e=>{const f=e.target.files[0];if(f)onFile(f);}} style={{display:'none'}}/>
      {d?<div style={{width:'100%'}}>
        <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:4}}>
          <span style={{fontSize:11,color:'#94a3b8'}}>📄 {d.fileName}</span>
          <div style={{display:'flex',gap:4}}>
            <button onClick={e=>{e.stopPropagation();onPrev();}} style={{fontSize:10,padding:'2px 7px',background:'rgba(59,130,246,0.1)',border:'1px solid rgba(59,130,246,0.2)',borderRadius:5,color:'#60a5fa',cursor:'pointer',fontFamily:'inherit'}}>{sp?'🔽 ซ่อน':'👁 ดู'}</button>
            <button onClick={e=>{e.stopPropagation();document.getElementById(id)?.click();}} style={{fontSize:10,padding:'2px 7px',background:'rgba(148,163,184,0.1)',border:'1px solid rgba(148,163,184,0.15)',borderRadius:5,color:'#94a3b8',cursor:'pointer',fontFamily:'inherit'}}>🔄</button>
          </div></div>
        <div style={{fontSize:11,color:'#64748b'}}>📊 {d.rowCount.toLocaleString()} แถว | 📋 {d.columns.length} คอลัมน์</div>
        {sp&&d.data.length>0&&<div style={{marginTop:6,overflowX:'auto',maxHeight:140,borderRadius:6,border:'1px solid rgba(148,163,184,0.1)'}}>
          <table style={{width:'100%',borderCollapse:'collapse',fontSize:10}}>
            <thead><tr>{d.columns.slice(0,6).map((c,i)=><th key={i} style={{padding:'3px 5px',background:'#1e293b',color:'#94a3b8',textAlign:'left',whiteSpace:'nowrap',position:'sticky',top:0}}>{String(c).substring(0,16)}</th>)}</tr></thead>
            <tbody>{d.data.slice(0,3).map((r,ri)=><tr key={ri}>{d.columns.slice(0,6).map((c,ci)=><td key={ci} style={{padding:'2px 5px',borderBottom:'1px solid rgba(148,163,184,0.05)',whiteSpace:'nowrap',color:'#cbd5e1',maxWidth:100,overflow:'hidden',textOverflow:'ellipsis'}}>{String(r[c]??'').substring(0,18)}</td>)}</tr>)}</tbody>
          </table></div>}
        {v?.warnings?.map((w,i)=><div key={i} style={{fontSize:10,color:'#fcd34d',marginTop:3}}>⚠️ {w}</div>)}
        {v?.errors?.map((e,i)=><div key={i} style={{fontSize:10,color:'#fca5a5',marginTop:3}}>❌ {e}</div>)}
      </div>:<><div style={{fontSize:28,opacity:0.3,marginBottom:2}}>📁</div><div style={{fontSize:11,color:'#94a3b8'}}>ลากไฟล์มาวาง หรือ คลิก</div><div style={{fontSize:10,color:'#475569'}}>.xlsx, .xls, .csv</div></>}
    </div>
  </div>)}