import { useState, useCallback } from "react";

/* ── THEME ─────────────────────────────────────────────── */
const G='#4ade80',GD='#16a34a',GF='#4ade8012';
const DARK ={bg:'#07100a',sf:'#0d170d',bd:'#1a3320',tx:'#dcfce7',mt:'#4a7a55',card:'#0a1a0a'};
const LIGHT={bg:'#f0fdf4',sf:'#ffffff', bd:'#bbf7d0',tx:'#14532d',mt:'#4a7a55',card:'#ffffff'};
const BRAND='🌿 Made by Sly 3la Alnaby · STEM الفيوم · S27';

/* ── HELPERS ────────────────────────────────────────────── */
const toP = s => s.split('_').map(w=>w[0].toUpperCase()+w.slice(1)).join('');
function guessUnit(n){
  if(/temp|_c$/.test(n))return'°C';
  if(/humid|moisture|pct$/.test(n))return'%';
  if(/lux|light/.test(n))return'lux';
  if(/co2|ppm|gas/.test(n))return'ppm';
  if(/^ph/.test(n))return'pH';
  if(/turb|ntu/.test(n))return'NTU';
  if(/oxygen|do_/.test(n))return'mg/L';
  if(/level|_cm$/.test(n))return'cm';
  return'unit';
}
/* Improved regex parser — catches float/double/int/long vars, sensor reads, and map() results */
function regexParse(code){
  const seen=new Set(),vars=[];
  const SKIP=/^(i|j|k|v|x|y|n|t|s|c|d|val|raw|buf|len|err|code|volt|tmp|result|prev|phV|tdsV|doV|pin|attempts|depth|start|count|idx|num|ret|status|attempts|t2|h2|sensor|reading)$/;

  // Pass 1: float/double/int/long variable declarations with assignment
  const declRe=/\b(float|double|int|long)\s+([a-zA-Z_]\w*)\s*=/g;
  let m;
  while((m=declRe.exec(code))!==null){
    const n=m[2];
    if(seen.has(n)||SKIP.test(n))continue;
    // Skip obvious non-sensor vars: pin numbers, thresholds named *pin*, *delay*, *max*, *min*, *cal*
    if(/pin$|delay|maxheat|minhumid|maxsoil|minsoil|minwater|maxwater|cal$|threshold|interval/i.test(n))continue;
    seen.add(n);
    vars.push({name:n,label:n.replace(/_/g,' ').replace(/\b\w/g,c=>c.toUpperCase()),unit:guessUnit(n)});
  }

  // Pass 2: variables assigned from sensor reads (dht.read*, analogRead, bme.*, etc.)
  const readRe=/([a-zA-Z_]\w*)\s*=\s*(?:dht\.\w+|bme\.\w+|sht\.\w+|analogRead|digitalRead|map\s*\(|Wire\.|sensors\.getTempC|tds\.|ph\.|ds\.|BH\w*\.)\s*[(\w]/g;
  while((m=readRe.exec(code))!==null){
    const n=m[1];
    if(seen.has(n)||SKIP.test(n))continue;
    if(/pin$|delay|maxheat|minhumid|cal$|threshold/i.test(n))continue;
    seen.add(n);
    vars.push({name:n,label:n.replace(/_/g,' ').replace(/\b\w/g,c=>c.toUpperCase()),unit:guessUnit(n)});
  }

  // Pass 3: sendData() call arguments if it exists
  const sendMatch=code.match(/sendData\s*\(([^)]+)\)/);
  if(sendMatch){
    sendMatch[1].split(',').map(s=>s.trim()).forEach(n=>{
      if(n&&!seen.has(n)&&!SKIP.test(n)&&/^[a-zA-Z_]\w*$/.test(n)){
        seen.add(n);
        vars.push({name:n,label:n.replace(/_/g,' ').replace(/\b\w/g,c=>c.toUpperCase()),unit:guessUnit(n)});
      }
    });
  }

  const is86=/ESP8266|NodeMCU/i.test(code);
  return{boardName:is86?'ESP8266 NodeMCU':'ESP32',wifiLib:is86?'ESP8266WiFi.h':'WiFi.h',
    httpLib:is86?'ESP8266HTTPClient.h':'HTTPClient.h',variables:vars,source:'regex'};
}
async function analyzeCode(code){
  try{
    const res=await fetch("https://api.anthropic.com/v1/messages",{
      method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({model:"claude-sonnet-4-20250514",max_tokens:800,
        messages:[{role:"user",content:
          'You are analyzing Arduino/ESP sensor code. Extract ALL sensor variables that should be sent to an API database.\n'+
          'Include: temperature, humidity, soil moisture, water level, light, CO2, pH, turbidity, dissolved oxygen, and similar sensor readings.\n'+
          'Exclude: pin numbers, thresholds (min/max), calibration values, delay times, loop counters.\n'+
          'Reply with ONLY a raw JSON object (no markdown, no explanation):\n'+
          '{"board":"esp32","boardName":"ESP32","wifiLib":"WiFi.h","httpLib":"HTTPClient.h","variables":[{"name":"temperature_c","label":"Temperature","unit":"°C"},{"name":"humidity_pct","label":"Humidity","unit":"%"}]}\n'+
          'board must be "esp32" or "esp8266". Use exact variable names from the code.\n'+
          'CODE:\n'+code.slice(0,2500)
        }]})});
    const d=await res.json();
    const txt=(d.content||[]).map(c=>c.text||'').join('').trim();
    // Try to find JSON block — handle markdown fences too
    const clean=txt.replace(/```json|```/g,'').trim();
    const s=clean.indexOf('{'),e=clean.lastIndexOf('}');
    if(s>-1&&e>-1){
      const r=JSON.parse(clean.slice(s,e+1));
      if(r.variables?.length>0)return{...r,source:'ai'};
    }
  }catch(_){}
  // Always fall back to improved regex
  return regexParse(code);
}

/* ── IP EXTRACTOR ──────────────────────────────────────── */
// Returns array of all valid private IPv4 addresses found in text
function extractAllIPv4(text){
  // Match complete IPv4 addresses: 4 octets each 0-255, not preceded/followed by digits or dots
  const re=/(?<![.\d])(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})(?![.\d])/g;
  const allFound=new Set();
  let m;
  while((m=re.exec(text))!==null){
    const ip=m[1];
    const parts=ip.split('.').map(Number);
    // Valid IP: each octet 0-255
    if(parts.some(p=>p>255))continue;
    // Include private ranges + common hotspot IPs
    const [a,b]=parts;
    if(a===10||a===172&&b>=16&&b<=31||(a===192&&b===168)){
      if(!ip.endsWith('.255')&&!ip.endsWith('.0'))allFound.add(ip);
    }
    // Also include ANY non-loopback IP if user pasted raw IP directly
  }
  // Also try: user typed a raw IP directly (no context)
  const trimmed=text.trim();
  if(/^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(trimmed)){
    const parts=trimmed.split('.').map(Number);
    if(!parts.some(p=>p>255))allFound.add(trimmed);
  }
  return [...allFound];
}
// Legacy single-return for backward compat
function extractIPv4(text){
  const all=extractAllIPv4(text);
  return all[0]||null;
}

/* Sanitize variable name to a valid SQL/C# identifier */
function sanitizeName(n){
  // Remove any non-alphanumeric/underscore characters, ensure starts with letter
  return n.replace(/[^a-zA-Z0-9_]/g,'_').replace(/^([^a-zA-Z_])/,'_$1');
}

function genSQL(vars,db){
  const safeCols=vars.map(v=>{
    const col=sanitizeName(v.name);
    return'    ['+col+']'+' '.repeat(Math.max(1,24-col.length))+'FLOAT';
  }).join(',\n');
  const spcols=vars.flatMap(v=>{
    const col=sanitizeName(v.name);
    return[
      '    ['+(col+'_min')+']'+' '.repeat(Math.max(1,26-(col+'_min').length))+'FLOAT',
      '    ['+(col+'_max')+']'+' '.repeat(Math.max(1,26-(col+'_max').length))+'FLOAT',
    ];
  }).join(',\n');
  return [
    '-- '+BRAND,
    '-- SSMS: New Query -> Paste -> F5',
    '',
    'IF NOT EXISTS (SELECT name FROM sys.databases WHERE name = N\''+db+'\')',
    '    CREATE DATABASE '+db+';',
    'GO',
    '',
    'USE '+db+';',
    'GO',
    '',
    'CREATE TABLE SensorReadings (',
    '    Id          INT IDENTITY(1,1) PRIMARY KEY,',
    '    ReadingTime DATETIME2 DEFAULT SYSDATETIME(),',
    safeCols,
    ');',
    'GO',
    '',
    'CREATE TABLE Species (',
    '    Id     INT IDENTITY(1,1) PRIMARY KEY,',
    '    Name   NVARCHAR(100), NameAr NVARCHAR(100), Type NVARCHAR(50),',
    spcols,
    ');',
    'GO',
    '',
    'CREATE TABLE Alerts (',
    '    Id        INT IDENTITY(1,1) PRIMARY KEY,',
    '    AlertTime DATETIME2 DEFAULT SYSDATETIME(),',
    '    Parameter NVARCHAR(50), Value FLOAT, MinVal FLOAT, MaxVal FLOAT,',
    '    Message   NVARCHAR(500)',
    ');',
    'GO',
    '',
    "PRINT '"+String.fromCharCode(10003)+' '+db+" created.';",
    'GO',
  ].join('\n');
}

/* Program.cs — now uses 0.0.0.0 (App2 improvement) so ESP can reach it */
function genProgramCs(){
  return [
    '// Program.cs — paste and replace everything',
    'var builder = WebApplication.CreateBuilder(args);',
    'builder.Services.AddControllers();',
    'builder.Services.AddCors(options =>',
    '    options.AddPolicy("AllowAll", policy =>',
    '        policy.AllowAnyOrigin()',
    '              .AllowAnyMethod()',
    '              .AllowAnyHeader()));',
    '',
    '// Listen on ALL interfaces — required for ESP32 to connect',
    '// Change back to localhost if only testing locally',
    'builder.WebHost.UseUrls("http://0.0.0.0:5000");',
    '',
    'var app = builder.Build();',
    '',
    '// IMPORTANT: order matters',
    'app.UseCors("AllowAll");',
    'app.UseRouting();',
    'app.UseAuthorization();',
    'app.MapControllers();',
    'app.Run();',
  ].join('\n');
}

function genSettings(db,pw){
  return [
    '{',
    '  "ConnectionStrings": {',
    '    "SmartFarmDB": "Server=localhost;Database='+db+';User Id=sa;Password='+pw+';TrustServerCertificate=True;"',
    '  },',
    '  "Logging": {',
    '    "LogLevel": { "Default": "Information", "Microsoft.AspNetCore": "Warning" }',
    '  },',
    '  "AllowedHosts": "*"',
    '}',
  ].join('\n');
}

function genLaunchSettings(){
  return [
    '{',
    '  "profiles": {',
    '    "http": {',
    '      "commandName": "Project",',
    '      "applicationUrl": "http://0.0.0.0:5000",',
    '      "launchBrowser": false,',
    '      "environmentVariables": {',
    '        "ASPNETCORE_ENVIRONMENT": "Development"',
    '      }',
    '    }',
    '  }',
    '}',
  ].join('\n');
}

function genModel(vars,projName){
  const ns=projName||'SmartFarmAPI';
  const props=vars.map(v=>'        public float? '+toP(sanitizeName(v.name))+' { get; set; }  // '+v.unit+' | JSON key: '+sanitizeName(v.name)).join('\n');
  return [
    'using System;',
    'namespace '+ns+'.Models {',
    '    public class SensorReading {',
    '        public int Id { get; set; }',
    '        public DateTime ReadingTime { get; set; } = DateTime.Now;',
    props||'        // no sensor variables detected',
    '    }',
    '}',
  ].join('\n');
}

function genController(vars,projName){
  const ns=projName||'SmartFarmAPI';
  // CRITICAL: SQL column names must exactly match CREATE TABLE column names (sanitized)
  // C# property names use PascalCase version of sanitized name
  // JSON keys from ESP must match SQL column names (sanitized original name)
  const cols=vars.map(v=>'['+sanitizeName(v.name)+']').join(', ');
  const vals=vars.map(v=>'@'+toP(sanitizeName(v.name))).join(', ');
  const addP=vars.map(v=>
    '                cmd.Parameters.AddWithValue("@'+toP(sanitizeName(v.name))+'", (object?)r.'+toP(sanitizeName(v.name))+' ?? DBNull.Value);'
  ).join('\n');
  return [
    'using System;',
    'using System.Collections.Generic;',
    'using System.Threading.Tasks;',
    'using Microsoft.AspNetCore.Mvc;',
    'using Microsoft.Data.SqlClient;',
    'using Microsoft.Extensions.Configuration;',
    'using '+ns+'.Models;',
    '',
    'namespace '+ns+'.Controllers {',
    '    [ApiController, Route("api/[controller]")]',
    '    public class SensorReadingsController : ControllerBase {',
    '',
    '        private readonly string _conn;',
    '        public SensorReadingsController(IConfiguration cfg)',
    '            => _conn = cfg.GetConnectionString("SmartFarmDB")!;',
    '',
    '        // POST api/sensorreadings  <- ESP sends data here',
    '        [HttpPost]',
    '        public async Task<IActionResult> Post([FromBody] SensorReading r) {',
    '            try {',
    '                await using var conn = new SqlConnection(_conn);',
    '                await conn.OpenAsync();',
    '                var sql = "INSERT INTO SensorReadings ('+cols+') VALUES ('+vals+')";',
    '                await using var cmd = new SqlCommand(sql, conn);',
    addP||'                // no parameters',
    '                await cmd.ExecuteNonQueryAsync();',
    '                return Ok(new { success = true, time = DateTime.Now });',
    '            } catch (Exception ex) { return StatusCode(500, new { error = ex.Message }); }',
    '        }',
    '',
    '        // GET api/sensorreadings/latest <- test in browser',
    '        [HttpGet("latest")]',
    '        public async Task<IActionResult> Latest([FromQuery] int count = 50) {',
    '            try {',
    '                await using var conn = new SqlConnection(_conn);',
    '                await conn.OpenAsync();',
    '                var cmd = new SqlCommand(',
    '                    $"SELECT TOP {count} * FROM SensorReadings ORDER BY ReadingTime DESC", conn);',
    '                await using var rd = await cmd.ExecuteReaderAsync();',
    '                var rows = new List<Dictionary<string, object>>();',
    '                while (await rd.ReadAsync()) {',
    '                    var row = new Dictionary<string, object>();',
    '                    for (int i = 0; i < rd.FieldCount; i++)',
    '                        row[rd.GetName(i)] = rd.GetValue(i);',
    '                    rows.Add(row);',
    '                }',
    '                return Ok(rows);',
    '            } catch (Exception ex) { return StatusCode(500, new { error = ex.Message }); }',
    '        }',
    '    }',
    '}',
  ].join('\n');
}

/* ESP code generator — merged: App1's structure + App2's timing + actuator control */
function genESP(analysis, origCode, ip, ssid, pass, minutes){
  const vars   = (analysis && analysis.variables) || [];
  const wLib   = (analysis && analysis.wifiLib)   || 'WiFi.h';
  const hLib   = (analysis && analysis.httpLib)   || 'HTTPClient.h';
  const board  = (analysis && analysis.boardName) || 'ESP32';
  const is86   = board.includes('8266');
  const code   = (origCode||'').trim();
  const timerMs = (minutes||1) * 60 * 1000;

  const inclRe = /#include\s*[<"][^"'>]+[>"]/g;
  const origInc= (code.match(inclRe)||[]).join('\n');

  function extractBody(src,fn){
    const re=new RegExp('void\\s+'+fn+'\\s*\\(\\s*\\)\\s*\\{');
    const m=re.exec(src); if(!m)return{body:'',full:''};
    let depth=0,i=m.index,start=-1;
    while(i<src.length){
      if(src[i]==='{'){depth++;if(depth===1)start=i;}
      else if(src[i]==='}'){depth--;if(depth===0)return{body:src.slice(start+1,i).trim(),full:src.slice(m.index,i+1)};}
      i++;
    }
    return{body:'',full:''};
  }

  let stripped=code.replace(inclRe,'');
  const setupR=extractBody(stripped,'setup');
  const loopR =extractBody(stripped,'loop');
  let globals=stripped;
  if(setupR.full)globals=globals.replace(setupR.full,'');
  if(loopR.full) globals=globals.replace(loopR.full,'');
  globals=globals.trim();
  // Fix: remove lone '/' lines that appear when stripping #include leaves orphaned slashes
  // Also collapse multiple blank lines into one
  globals=globals.split('\n')
    .map(line=>line.trimEnd())
    .filter((line,i,arr)=>{
      // Remove lines that are ONLY a single slash (not //)
      if(/^\/\s*$/.test(line))return false;
      // Remove orphaned comment-only lines that are empty after stripping
      return true;
    })
    .join('\n')
    .replace(/\n{3,}/g,'\n\n') // collapse 3+ blank lines into 2
    .trim();
  const loopBody=(loopR.body||'').replace(/\n?\s*delay\s*\(\s*\d+\s*\)\s*;/g,'').trim();
  const setupBody=setupR.body||'  Serial.begin(115200);';

  // JSON keys MUST match SQL column names exactly (sanitized)
  const jLines=vars.map(v=>'  payload += "\\"'+sanitizeName(v.name)+'\\": " + String('+v.name+') + ",";').join('\n');
  const varList=vars.map(v=>'float '+v.name).join(', ');
  const callList=vars.map(v=>v.name).join(', ');
  const httpBegin=is86?'  WiFiClient client;\n  http.begin(client, API_URL);':'  http.begin(API_URL);';

  return [
    '// SmartFarm Final | '+BRAND,
    '// Board: '+board+' | API: http://'+ip+'/api/sensorreadings',
    '// Send interval: every '+minutes+' minute(s) = '+timerMs+'ms',
    '',
    '// Sensor Libraries',
    origInc||'// (no sensor libraries)',
    '',
    '// WiFi & HTTP',
    '#include <'+wLib+'>',
    '#include <'+hLib+'>',
    '',
    'const char* SSID    = "'+(ssid||'YOUR_WIFI_NAME')+'";',
    'const char* PASS    = "'+(pass||'YOUR_WIFI_PASSWORD')+'";',
    'const char* API_URL = "http://'+ip+'/api/sensorreadings";',
    '',
    '// Send timer (App2 feature)',
    'unsigned long lastTimeSent = 0;',
    'const unsigned long TIMER_DELAY = '+timerMs+'; // '+minutes+' min',
    '',
    globals||'',
    '',
    'void connectWiFi() {',
    '  if(WiFi.status()==WL_CONNECTED) return;',
    '  WiFi.begin(SSID, PASS);',
    '  Serial.print("Connecting");',
    '  int t=0;',
    '  while(WiFi.status()!=WL_CONNECTED&&t<20){delay(500);Serial.print(".");t++;}',
    '  if(WiFi.status()==WL_CONNECTED)',
    '    Serial.println("\\n✓ IP: "+WiFi.localIP().toString());',
    '  else',
    '    Serial.println("\\n✗ Failed — check SSID/PASS and 2.4GHz band");',
    '}',
    '',
    'void sendData('+varList+') {',
    '  if(WiFi.status()!=WL_CONNECTED) { connectWiFi(); return; }',
    '  HTTPClient http;',
    httpBegin,
    '  http.addHeader("Content-Type","application/json");',
    '  String payload="{";',
    jLines,
    '  if(payload.endsWith(","))payload.remove(payload.length()-1);',
    '  payload+="}";',
    '  Serial.println("\\n--- Sending to API ---");',
    '  int code=http.POST(payload);',
    '  if(code==200) Serial.println("✓ SUCCESS 200 — Data saved!");',
    '  else if(code==-1) Serial.println("✗ Connection Refused — Check IP, Firewall, VPN");',
    '  else Serial.println("✗ HTTP "+String(code));',
    '  http.end();',
    '}',
    '',
    'void setup() {',
    setupBody,
    '  connectWiFi();',
    '  Serial.println("--- SYSTEM ONLINE ---");',
    '}',
    '',
    'void loop() {',
    loopBody,
    '',
    '  // Send every '+minutes+' minute(s)',
    '  if(millis()-lastTimeSent>TIMER_DELAY){',
    '    sendData('+callList+');',
    '    lastTimeSent=millis();',
    '  }',
    '  delay(2000);',
    '}',
  ].join('\n');
}

/* ── COPY / DOWNLOAD HELPERS ─────────────────────────────── */
function copyText(text){
  if(navigator.clipboard&&navigator.clipboard.writeText){
    return navigator.clipboard.writeText(text).catch(()=>fallback(text));
  }
  return fallback(text);
}
function fallback(text){
  try{
    const ta=document.createElement('textarea');
    ta.value=text;
    ta.setAttribute('readonly','');
    ta.style.cssText='position:fixed;top:0;left:0;width:2em;height:2em;padding:0;border:none;outline:none;box-shadow:none;background:transparent;';
    document.body.appendChild(ta);
    ta.focus(); ta.select();
    ta.setSelectionRange(0,99999);
    const ok=document.execCommand('copy');
    document.body.removeChild(ta);
    return ok ? Promise.resolve() : Promise.reject();
  }catch(e){ return Promise.reject(e); }
}
function dlFile(content,filename){
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([content],{type:'text/plain'}));
  a.download=filename; a.click();
}

/* ── SHARED UI ──────────────────────────────────────────── */
function CB({code,fn,T}){
  const Th=T||DARK;
  const[ok,setOk]=useState(false);
  const[err,setErr]=useState(false);
  const copy=()=>{
    copyText(code)
      .then(()=>{setOk(true);setErr(false);setTimeout(()=>setOk(false),2000);})
      .catch(()=>{setErr(true);setTimeout(()=>setErr(false),2000);});
  };
  return(
    <div style={{borderRadius:10,overflow:'hidden',border:'1px solid '+Th.bd,marginTop:10}}>
      <div style={{background:Th.card,padding:'7px 12px',display:'flex',justifyContent:'space-between',alignItems:'center',borderBottom:'1px solid '+Th.bd}}>
        <span style={{color:Th.mt,fontSize:11,fontFamily:'monospace'}}>{fn}</span>
        <div style={{display:'flex',gap:6}}>
          <button onClick={()=>dlFile(code,fn)} style={{background:'transparent',color:Th.mt,border:'1px solid '+Th.bd,borderRadius:6,padding:'3px 10px',cursor:'pointer',fontSize:11,fontFamily:'monospace'}}>⬇</button>
          <button onClick={copy} style={{background:ok?GF:'transparent',color:ok?G:Th.mt,border:'1px solid '+(ok?G:Th.bd),borderRadius:6,padding:'3px 10px',cursor:'pointer',fontSize:11,fontFamily:'monospace'}}>
            {ok?'✓ Copied':err?'✗ يدوياً':'📋 Copy'}
          </button>
        </div>
      </div>
      <pre style={{margin:0,padding:'12px 14px',overflowX:'auto',background:'#050b05',color:'#bbf7d0',fontSize:11,lineHeight:1.6,fontFamily:'monospace',maxHeight:320}}>{code}</pre>
    </div>
  );
}

function CopyBtn({text,T}){
  const Th=T||DARK;
  const[ok,setOk]=useState(false);
  return(
    <button onClick={()=>copyText(text).then(()=>{setOk(true);setTimeout(()=>setOk(false),2000)})}
      style={{background:ok?GF:'#1a3020',color:ok?G:Th.mt,border:'1px solid '+(ok?G:Th.bd),borderRadius:6,padding:'4px 12px',cursor:'pointer',fontSize:12,fontFamily:'monospace'}}>
      {ok?'✓ Copied':'📋 Copy'}
    </button>
  );
}

function Btn({label,onClick,disabled,type,T}){
  const Th=T||DARK;
  const bg={p:'linear-gradient(135deg,'+G+','+GD+')',g:Th.sf,o:'transparent',r:'linear-gradient(135deg,#ef4444,#dc2626)'}[type||'p'];
  const cl={p:'#001a00',g:Th.tx,o:G,r:'white'}[type||'p'];
  const bd={p:'none',g:'1px solid '+Th.bd,o:'1px solid '+G,r:'none'}[type||'p'];
  return <button onClick={onClick} disabled={disabled} style={{background:bg,color:cl,border:bd,padding:'11px 24px',borderRadius:10,fontSize:14,fontWeight:700,cursor:disabled?'not-allowed':'pointer',opacity:disabled?0.4:1,fontFamily:'monospace',whiteSpace:'nowrap'}}>{label}</button>;
}
function NavRow({onBack,onNext,nextLabel,disabled,hideBack,T}){
  return(
    <div style={{display:'flex',justifyContent:'space-between',marginTop:24}}>
      {hideBack?<div/>:<Btn label="← السابق" onClick={onBack} type="g" T={T}/>}
      <Btn label={nextLabel||'التالي ←'} onClick={onNext} disabled={disabled} T={T}/>
    </div>
  );
}
function Title({icon,title,sub,time,T}){
  const Th=T||DARK;
  const isAr=/[\u0600-\u06FF]/.test(title);
  return(
    <div style={{marginBottom:18}}>
      <div style={{display:'flex',alignItems:'center',gap:10,marginBottom:6}}>
        <span style={{fontSize:26}}>{icon}</span>
        {time&&<span style={{background:GF,color:G,fontSize:11,fontFamily:'monospace',padding:'2px 10px',borderRadius:20}}>⏱ {time}</span>}
      </div>
      <h2 style={{margin:0,fontSize:20,fontWeight:900,color:G,fontFamily:isAr?'"Cairo",Tahoma,sans-serif':'monospace',direction:isAr?'rtl':'ltr',textAlign:isAr?'right':'left'}}>{title}</h2>
      {sub&&<p style={{margin:'5px 0 0',color:Th.mt,fontSize:13,direction:'rtl',textAlign:'right',fontFamily:'"Cairo",Tahoma,sans-serif'}}>{sub}</p>}
    </div>
  );
}
function Note({children,type,T}){
  const Th=T||DARK;
  const c={i:[GF,G+'30',Th.tx],w:['#fef08a10','#fef08a40','#fef08a'],e:['#fca5a510','#fca5a540','#fca5a5']}[type||'i'];
  return <div style={{background:c[0],border:'1px solid '+c[1],borderRadius:10,padding:'11px 15px',marginTop:10,fontSize:13,color:c[2],lineHeight:1.8,direction:'rtl',textAlign:'right',fontFamily:'"Cairo",Tahoma,sans-serif'}}>{children}</div>;
}
function Steps({items,T}){
  const Th=T||DARK;
  return(
    <div style={{display:'flex',flexDirection:'column',gap:9,marginBottom:14}}>
      {items.map((s,i)=>(
        <div key={i} style={{display:'flex',gap:10,background:Th.sf,border:'1px solid '+Th.bd,borderRadius:9,padding:'10px 12px'}}>
          <div style={{flexShrink:0,width:24,height:24,borderRadius:'50%',background:GF,border:'1px solid '+G,display:'flex',alignItems:'center',justifyContent:'center',color:G,fontWeight:700,fontSize:11}}>{i+1}</div>
          <div>
            <div style={{color:Th.tx,fontWeight:700,fontSize:13,marginBottom:2,direction:'rtl',textAlign:'right',fontFamily:'"Cairo",Tahoma,sans-serif'}}>{s.t}</div>
            <div style={{color:Th.mt,fontSize:12,lineHeight:1.7,direction:'rtl',textAlign:'right',fontFamily:'"Cairo",Tahoma,sans-serif'}}>{s.d}</div>
            {s.code&&<div style={{background:'#050b05',border:'1px solid '+Th.bd,borderRadius:6,padding:'5px 10px',marginTop:5,fontFamily:'monospace',fontSize:11,color:'#4ade80'}}>{s.code}</div>}
          </div>
        </div>
      ))}
    </div>
  );
}

/* ── INFO ROW (from App2) ────────────────────────────────── */
function InfoRow({icon,text,warn,T}){
  const Th=T||DARK;
  return(
    <div style={{display:'flex',gap:10,marginBottom:10,alignItems:'flex-start'}}>
      <span style={{flexShrink:0}}>{icon}</span>
      <span style={{color:warn?'#fef08a':Th.tx,lineHeight:1.7,fontSize:13,fontFamily:'"Cairo",Tahoma,sans-serif'}}>{text}</span>
    </div>
  );
}

/* ── WINDOWS MOCK ───────────────────────────────────────── */
function Win({title,children,w}){
  return(
    <div style={{borderRadius:8,overflow:'hidden',border:'1px solid #aaa',boxShadow:'0 12px 40px #00000060',maxWidth:w||440,margin:'0 auto',fontFamily:'"Segoe UI",sans-serif',fontSize:13,color:'#1a1a1a'}}>
      <div style={{background:'linear-gradient(180deg,#1a5fb4,#1347a0)',padding:'7px 0 7px 12px',display:'flex',justifyContent:'space-between',alignItems:'center'}}>
        <span style={{color:'white',fontSize:12}}>{title}</span>
        <div style={{display:'flex'}}>
          {['─','□'].map(c=><div key={c} style={{width:38,height:26,display:'flex',alignItems:'center',justifyContent:'center',color:'white'}}>{c}</div>)}
          <div style={{width:38,height:26,background:'#c42b1c',display:'flex',alignItems:'center',justifyContent:'center',color:'white'}}>✕</div>
        </div>
      </div>
      <div style={{background:'#f5f5f5',padding:16,minHeight:60}}>{children}</div>
    </div>
  );
}
function WBtn({label,primary,red}){
  return <div style={{display:'inline-flex',alignItems:'center',justifyContent:'center',padding:'5px 16px',background:primary?'linear-gradient(180deg,#4a9ef5,#0067c0)':'#e8e8e8',color:primary?'white':'#333',border:red?'3px solid #e81123':(primary?'1px solid #0053a0':'1px solid #aaa'),borderRadius:4,cursor:'pointer',fontWeight:primary?600:400,fontSize:12,boxShadow:red?'0 0 0 3px #e8112330':'none'}}>{label}</div>;
}
function RedArrow({label}){return <div style={{textAlign:'center',marginTop:8}}><span style={{background:'#e81123',color:'white',fontSize:12,fontWeight:700,padding:'4px 16px',borderRadius:12}}>☝ {label}</span></div>;}
function WCheck({label,checked,highlight}){
  return(
    <div style={{display:'flex',alignItems:'center',gap:8,padding:'5px 8px',background:highlight?'#fffde7':'transparent',border:highlight?'2px solid #e81123':'2px solid transparent',borderRadius:5}}>
      <div style={{width:15,height:15,border:'2px solid '+(checked?'#0067c0':'#aaa'),background:checked?'#0067c0':'white',borderRadius:2,display:'flex',alignItems:'center',justifyContent:'center'}}>
        {checked&&<span style={{color:'white',fontSize:10}}>✓</span>}
      </div>
      <span style={{fontWeight:highlight?700:400,color:highlight?'#222':'#333',fontSize:12}}>{label}</span>
    </div>
  );
}

/* ── PHASE BAR ──────────────────────────────────────────── */
/* Merged phases: added Network (📶) and Firewall (🔥) from App2 */
const PHS=[
  {id:0,l:'الكود',i:'💻'},
  {id:1,l:'SSMS',i:'🗄️'},
  {id:2,l:'DB',i:'📊'},
  {id:3,l:'VS',i:'🛠️'},
  {id:4,l:'API',i:'🌐'},
  {id:5,l:'شبكة',i:'📶'},
  {id:6,l:'تشغيل',i:'▶️'},
  {id:7,l:'ESP',i:'📡'},
  {id:8,l:'تيست',i:'✅'},
];
function PhaseBar({cur,T}){
  const Th=T||DARK;
  return(
    <div style={{background:Th.sf,borderBottom:'1px solid '+Th.bd,padding:'8px 12px',overflowX:'auto'}}>
      <div style={{display:'flex',alignItems:'center',maxWidth:700,margin:'0 auto'}}>
        {PHS.map((p,i)=>{
          const done=p.id<cur,active=p.id===cur;
          return(
            <div key={p.id} style={{display:'flex',alignItems:'center'}}>
              <div style={{display:'flex',flexDirection:'column',alignItems:'center',gap:2,opacity:done?.6:active?1:.3}}>
                <div style={{width:28,height:28,borderRadius:'50%',background:(done||active)?G:Th.bd,display:'flex',alignItems:'center',justifyContent:'center',fontSize:done?11:13,boxShadow:active?'0 0 12px '+G+'60':'',transition:'all .3s'}}>
                  {done?<span style={{color:'#001a00',fontWeight:900,fontSize:11}}>✓</span>:p.i}
                </div>
                <span style={{fontSize:8,color:active?G:Th.mt,whiteSpace:'nowrap',fontFamily:'monospace'}}>{p.l}</span>
              </div>
              {i<PHS.length-1&&<div style={{width:14,height:2,background:done?G:Th.bd,margin:'0 2px',marginBottom:13,flexShrink:0,transition:'background .3s'}}/>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ── TROUBLESHOOT (merged both apps' errors) ─────────────── */
const ERRORS=[
  {q:'"unable to connect to web server" في VS',a:'بجانب زرار ▶ في VS فيه سهم ↓ — اضغطه واختار "http" مش "https" أو "IIS Express". لو مش ظاهر راجع ملف launchSettings.json'},
  {q:'SocketException (10049) — الـ API مش بيشتغل',a:'المشكلة في الـ URL — استخدم 0.0.0.0 في Program.cs مش localhost. UseUrls("http://0.0.0.0:5000")'},
  {q:'Connection refused أو ✗ HTTP -1 من الـ ESP',a:'1) تأكد إن VS شغّال وضغطت F5. 2) أغلق VPN على الجهازين. 3) تأكد إن الـ ESP والـ PC على نفس الشبكة (2.4GHz). 4) شغّل أمر الـ Firewall من خطوة الـ Firewall.'},
  {q:'Windows Firewall بيبلوك الـ API',a:'شغّل cmd كـ Administrator: netsh advfirewall firewall add rule name="SmartFarm API" dir=in action=allow protocol=TCP localport=5000\nلو مش شغّال: افتح Windows Defender Firewall → Turn off مؤقتاً وجرب'},
  {q:'Login failed for user "sa"',a:'كلمة السر SA غلط في appsettings.json. راجع خطوة تفعيل SA وتأكد من الكلمة. أو شغّل في SSMS: ALTER LOGIN sa WITH PASSWORD = \'NewPassword\''},
  {q:'AddSwaggerGen أو UseSwagger error',a:'احذف أي سطر فيه Swagger من Program.cs — مش محتاجه للـ ESP'},
  {q:'✗ HTTP 500 من الـ ESP',a:'افتح المتصفح: http://localhost:5000/api/sensorreadings/latest — هتشوف رسالة الخطأ بالتفصيل. غالباً اسم الأعمدة في SQL مختلف عن JSON'},
  {q:'✗ HTTP 404 من الـ ESP',a:'الـ API URL غلط — تأكد من /api/sensorreadings بالضبط'},
  {q:'الـ ESP بيطبع Connecting.... بس مش بيتصل بـ WiFi',a:'1) تأكد من اسم وكلمة السر. 2) الـ ESP مش بيدعم 5GHz — تأكد إن الـ Hotspot/Router على 2.4GHz. 3) قرّب الـ ESP من الراوتر'},
  {q:'Cannot find column — خطأ في INSERT',a:'أسماء الأعمدة في SensorReadings لازم تطابق المتغيرات في الكود. تأكد إنك شغّلت SQL Script الصح'},
  {q:'VPN بيسبب connection refused',a:'أغلق الـ VPN على اللابتوب اللي عليه الـ API وعلى الجهاز اللي عمل الـ Hotspot. الـ VPN بيغير الـ routing ويمنع الاتصال حتى لو كل حاجة تانية صح'},
  {q:'الـ IP بيتغير كل مرة',a:'الـ IP بيتغير كل ما تفتح شبكة جديدة. دايماً شغّل ipconfig بعد الاتصال على الـ Hotspot وحدّث الـ IP في كود الـ ESP'},
  {q:'البيانات مش بتتحفظ رغم 200',a:'اسم الـ columns في SQL مختلف عن JSON — تأكد من التطابق التام بين أسماء المتغيرات في الكود والأعمدة في قاعدة البيانات'},
  {q:'لازم VS يفضل شغّال — لو أقفلته الـ ESP مش هيتصل',a:'الـ API بيشتغل طول ما VS شغّال. لو عايز يشتغل دايماً استخدم dotnet run من cmd بدل VS'},
];
function Troubleshoot({onClose,T}){
  const Th=T||DARK;
  const[open,setOpen]=useState(null);
  return(
    <div style={{position:'fixed',inset:0,background:'#000000bb',zIndex:999,display:'flex',alignItems:'center',justifyContent:'center',padding:16}}>
      <div style={{background:Th.bg,border:'1px solid '+Th.bd,borderRadius:16,width:'100%',maxWidth:580,maxHeight:'85vh',overflow:'auto',padding:22}}>
        <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:16}}>
          <h2 style={{margin:0,color:G,fontFamily:'monospace',fontSize:18}}>🛠️ مشكلة؟</h2>
          <button onClick={onClose} style={{background:'transparent',border:'1px solid '+Th.bd,color:Th.tx,borderRadius:8,padding:'6px 14px',cursor:'pointer',fontSize:13}}>✕</button>
        </div>
        {ERRORS.map((e,i)=>(
          <div key={i} style={{border:'1px solid '+(open===i?G:Th.bd),borderRadius:10,marginBottom:8,overflow:'hidden'}}>
            <div onClick={()=>setOpen(open===i?null:i)} style={{padding:'12px 14px',cursor:'pointer',display:'flex',justifyContent:'space-between',alignItems:'center',background:open===i?GF:Th.sf}}>
              <span style={{color:Th.tx,fontSize:13,fontWeight:open===i?700:400,direction:'rtl',fontFamily:'"Cairo",Tahoma,sans-serif'}}>❓ {e.q}</span>
              <span style={{color:G,fontSize:18,marginLeft:8}}>{open===i?'−':'+'}</span>
            </div>
            {open===i&&<div style={{padding:'12px 14px',background:Th.card,borderTop:'1px solid '+Th.bd,color:Th.mt,fontSize:13,lineHeight:1.8,direction:'rtl',textAlign:'right',fontFamily:'"Cairo",Tahoma,sans-serif',whiteSpace:'pre-line'}}>✅ {e.a}</div>}
          </div>
        ))}
      </div>
    </div>
  );
}

/* ── CONFIRM DIALOG ─────────────────────────────────────── */
function ConfirmDlg({onYes,onNo,T}){
  const Th=T||DARK;
  return(
    <div style={{position:'fixed',inset:0,background:'#000000bb',zIndex:9999,display:'flex',alignItems:'center',justifyContent:'center',padding:20}}>
      <div style={{background:Th.bg,border:'2px solid '+Th.bd,borderRadius:16,padding:28,maxWidth:340,width:'100%',textAlign:'center'}}>
        <div style={{fontSize:40,marginBottom:12}}>🔄</div>
        <p style={{color:Th.tx,fontSize:15,fontFamily:'"Cairo",Tahoma,sans-serif',lineHeight:1.7,marginBottom:22,direction:'rtl'}}>هتبدأ مشروع جديد — كل البيانات هتتمسح. متأكد؟</p>
        <div style={{display:'flex',gap:10,justifyContent:'center'}}>
          <button onClick={onYes} style={{background:'linear-gradient(135deg,#ef4444,#dc2626)',color:'white',border:'none',borderRadius:10,padding:'10px 24px',fontSize:14,fontWeight:800,cursor:'pointer',fontFamily:'"Cairo",sans-serif'}}>نعم</button>
          <button onClick={onNo}  style={{background:Th.sf,color:Th.tx,border:'1px solid '+Th.bd,borderRadius:10,padding:'10px 24px',fontSize:14,fontWeight:700,cursor:'pointer',fontFamily:'"Cairo",sans-serif'}}>لا، ارجع</button>
        </div>
      </div>
    </div>
  );
}

/* ── CERTIFICATE ────────────────────────────────────────── */
function Cert({name,db,board,api,onClose}){
  return(
    <div style={{position:'fixed',inset:0,background:'#000000cc',zIndex:999,display:'flex',alignItems:'center',justifyContent:'center',padding:16}}>
      <div style={{background:'linear-gradient(135deg,#0a2a0a,#0d1f0d)',border:'3px solid '+G,borderRadius:20,width:'100%',maxWidth:500,padding:32,textAlign:'center',boxShadow:'0 0 60px '+G+'40'}}>
        <div style={{fontSize:44,marginBottom:8}}>🏆</div>
        <div style={{color:G,fontSize:12,fontFamily:'monospace',letterSpacing:3,marginBottom:4}}>CERTIFICATE OF COMPLETION</div>
        <div style={{color:'#bbf7d0',fontSize:20,fontWeight:900,fontFamily:'"Cairo",sans-serif',direction:'rtl',marginBottom:4}}>شهادة إتمام</div>
        <div style={{width:60,height:2,background:'linear-gradient(90deg,transparent,'+G+',transparent)',margin:'10px auto'}}/>
        <div style={{color:'#bbf7d0',fontSize:13,marginBottom:4}}>هذا يُشهد بأن الطالب</div>
        <div style={{color:G,fontSize:26,fontWeight:900,fontFamily:'"Cairo",sans-serif',direction:'rtl',marginBottom:12}}>{name||'الطالب'}</div>
        <div style={{background:'#0a1a0a',border:'1px solid '+G+'30',borderRadius:10,padding:12,marginBottom:16,textAlign:'right',direction:'rtl'}}>
          {[['البورد',board],['قاعدة البيانات',db],['الـ API',api]].map(([k,v])=>(
            <div key={k} style={{display:'flex',justifyContent:'space-between',marginBottom:4,fontSize:12}}>
              <span style={{color:G,fontFamily:'monospace'}}>{v}</span>
              <span style={{color:'#4a7a55'}}>{k}</span>
            </div>
          ))}
        </div>
        <div style={{color:'#4a7a55',fontSize:11,marginBottom:14}}>{new Date().toLocaleDateString('ar-EG',{year:'numeric',month:'long',day:'numeric'})}</div>
        <div style={{display:'flex',gap:10,justifyContent:'center'}}>
          <button onClick={()=>window.print()} style={{background:'linear-gradient(135deg,'+G+','+GD+')',color:'#001a00',border:'none',borderRadius:10,padding:'10px 22px',cursor:'pointer',fontSize:14,fontWeight:700,fontFamily:'monospace'}}>🖨️ اطبع</button>
          <button onClick={onClose} style={{background:'transparent',border:'1px solid '+G,color:G,borderRadius:10,padding:'10px 18px',cursor:'pointer',fontSize:14,fontFamily:'monospace'}}>إغلاق</button>
        </div>
      </div>
    </div>
  );
}

/* ── VIDEO SCREEN ───────────────────────────────────────── */
function VideoScreen({icon,title,sub,vid,time,onNext,onBack,T}){
  const Th=T||DARK;
  const url='https://www.youtube.com/watch?v='+vid;
  return(
    <div>
      <Title icon={icon} title={title} sub={sub} time={time} T={Th}/>
      <div style={{background:Th.sf,border:'1px solid '+Th.bd,borderRadius:14,padding:28,textAlign:'center',marginBottom:14}}>
        <div style={{fontSize:48,marginBottom:10}}>🎬</div>
        <div style={{color:Th.mt,fontSize:12,fontFamily:'monospace',marginBottom:18}}>youtube.com/watch?v={vid}</div>
        <button onClick={()=>window.open(url,'_blank')} style={{background:'linear-gradient(135deg,#ff0000,#cc0000)',color:'white',border:'none',borderRadius:50,padding:'13px 32px',fontSize:15,fontWeight:800,cursor:'pointer',fontFamily:'monospace',boxShadow:'0 6px 24px #ff000050'}}>
          ▶ افتح على YouTube
        </button>
      </div>
      <Note T={Th}>👆 اضغط الزرار — هيفتح YouTube في نافذة جديدة — شوفه وارجع واضغط التالي</Note>
      <NavRow onBack={onBack} onNext={onNext} nextLabel="خلصت ←" T={Th}/>
    </div>
  );
}

/* ══════════════════════════════════════════════════════════
   SCREEN COMPONENTS
══════════════════════════════════════════════════════════ */

/* PHASE -1 */
function S_Hero({onNext,T}){
  const Th=T||DARK;
  return(
    <div style={{textAlign:'center',padding:'50px 20px 40px'}}>
      <div style={{display:'inline-block',background:Th.sf,border:'1px solid '+Th.bd,borderRadius:50,padding:'4px 16px',fontSize:11,color:G,fontFamily:'monospace',marginBottom:20,letterSpacing:2}}>● CAPSTONE CHALLENGE 2025-2026</div>
      <h1 style={{fontSize:'clamp(28px,7vw,64px)',fontWeight:900,color:G,fontFamily:'"Cairo",sans-serif',margin:'0 0 6px',textShadow:'0 0 80px '+G+'40',lineHeight:1.1,direction:'rtl'}}>صلِّي على النبي ﷺ</h1>
      <div style={{fontSize:11,color:Th.mt,letterSpacing:4,marginBottom:20,fontFamily:'monospace',textTransform:'uppercase'}}>SmartFarm Full Toolkit</div>
      <p style={{fontSize:'clamp(13px,2.5vw,16px)',color:Th.tx,maxWidth:460,margin:'0 auto 28px',lineHeight:1.7,direction:'rtl',fontFamily:'"Cairo",Tahoma,sans-serif'}}>الصق كودك → تحليل تلقائي → SQL + ASP.NET + شبكة + Firewall + ESP جاهزين</p>
      <button onClick={onNext} style={{background:'linear-gradient(135deg,'+G+','+GD+')',color:'#001a00',border:'none',borderRadius:50,padding:'14px 36px',fontSize:16,fontWeight:800,cursor:'pointer',fontFamily:'monospace',boxShadow:'0 8px 32px '+GD+'50',marginBottom:36}}>ابدأ الآن →</button>
      <div style={{display:'flex',gap:8,justifyContent:'center',flexWrap:'wrap'}}>
        {[['🗺️','Big Picture'],['🗄️','SQL Server'],['🌐','ASP.NET'],['📶','Network Setup'],['🔥','Firewall'],['📡','ESP Code'],['🏆','Certificate'],['🛠️','Troubleshoot']].map(([ic,tx])=>(
          <div key={tx} style={{background:Th.sf,border:'1px solid '+Th.bd,borderRadius:9,padding:'8px 12px',fontSize:11,color:Th.tx,display:'flex',alignItems:'center',gap:6}}>{ic} {tx}</div>
        ))}
      </div>
    </div>
  );
}

/* PHASE 0 */
function S_BigPicture({onNext,onBack,T}){
  const Th=T||DARK;
  return(
    <div>
      <Title icon="🗺️" title="كيف يشتغل النظام؟" sub="افهم الصورة الكبيرة قبل ما تبدأ" time="~3 دقائق" T={Th}/>
      <div style={{background:Th.sf,border:'1px solid '+Th.bd,borderRadius:14,padding:20,marginBottom:14}}>
        <svg viewBox="0 0 460 220" style={{width:'100%',maxWidth:460,display:'block',margin:'0 auto'}}>
          <defs><marker id="a" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto"><path d="M0,0 L0,6 L8,3 z" fill={G} opacity=".7"/></marker></defs>
          {[
            ['🌡️ Sensors','reads',30,10,30,60],
            ['📡 ESP32','WiFi',30,90,30,140],
            ['📶 Hotspot','network',30,170,180,195],
            ['🌐 API','saves',200,170,200,130],
            ['🗄️ SQL Server','stores',200,100,200,50],
            ['📊 Data','',200,10,null,null],
          ].map(([label,arrow,x,y,tx,ty],i)=>(
            <g key={i}>
              <rect x={x} y={y} width={110} height={38} rx="7" fill={Th.card} stroke={G} strokeWidth="1.5" opacity=".9"/>
              <text x={x+55} y={y+14} textAnchor="middle" fill={Th.tx} fontSize="10" fontWeight="700">{label}</text>
              {arrow&&<text x={x+55} y={y+30} textAnchor="middle" fill={Th.mt} fontSize="9">{arrow}</text>}
              {tx&&<line x1={x+55} y1={y+38} x2={tx+(tx===180?0:55)} y2={ty} stroke={G} strokeWidth="1.5" opacity=".5" markerEnd="url(#a)"/>}
            </g>
          ))}
          <text x={340} y={110} textAnchor="middle" fill={G} fontSize="9" fontFamily="monospace">Firewall ✓</text>
          <text x={340} y={125} textAnchor="middle" fill={Th.mt} fontSize="9" fontFamily="monospace">Port 5000 open</text>
        </svg>
      </div>
      <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:8,marginBottom:14}}>
        {[
          {n:'1',t:'الكود',d:'تحليل الـ ESP تلقائياً بـ AI'},
          {n:'2',t:'SQL + API',d:'نص SQL وكود .NET جاهز'},
          {n:'3',t:'الشبكة',d:'Hotspot + VPN + IP extractor'},
          {n:'4',t:'ESP',d:'كود نهائي مع timer وإرسال'},
        ].map(s=>(
          <div key={s.n} style={{background:Th.sf,border:'1px solid '+Th.bd,borderRadius:9,padding:10,display:'flex',gap:8}}>
            <div style={{width:22,height:22,borderRadius:'50%',background:GF,border:'1px solid '+G,display:'flex',alignItems:'center',justifyContent:'center',color:G,fontWeight:700,fontSize:11,flexShrink:0}}>{s.n}</div>
            <div>
              <div style={{color:Th.tx,fontWeight:700,fontSize:12,direction:'rtl',fontFamily:'"Cairo",sans-serif'}}>{s.t}</div>
              <div style={{color:Th.mt,fontSize:11,direction:'rtl',fontFamily:'"Cairo",sans-serif'}}>{s.d}</div>
            </div>
          </div>
        ))}
      </div>
      <Note T={Th}>💡 الويزارد ده دمج أداتين في واحدة — هيخليك تعمل كل ده خطوة بخطوة!</Note>
      <NavRow onBack={onBack} onNext={onNext} T={Th}/>
    </div>
  );
}

function S_Code({state,upd,onNext,onBack,T}){
  const Th=T||DARK;
  const[busy,setBusy]=useState(false);
  const go=async()=>{
    if(!state.code.trim())return;
    setBusy(true);
    const r=await analyzeCode(state.code);
    upd('analysis',r);
    setBusy(false); onNext();
  };
  return(
    <div>
      <Title icon="💻" title="الصق كود الأردوينو" sub="الكود اللي بيقرأ السينسورز — مش لازم فيه WiFi" time="~2 دقيقة" T={Th}/>
      <textarea value={state.code} onChange={e=>upd('code',e.target.value)}
        placeholder={"void loop() {\n  float temperature_c = dht.readTemperature();\n  float humidity_pct  = dht.readHumidity();\n  delay(5000);\n}"}
        style={{width:'100%',height:240,padding:13,background:'#050b05',border:'1px solid '+Th.bd,borderRadius:11,color:'#bbf7d0',fontSize:12,fontFamily:'monospace',lineHeight:1.6,resize:'vertical',outline:'none',boxSizing:'border-box'}}/>
      <Note T={Th}>💡 لو الـ AI فشل → بيتحلل بـ regex تلقائياً</Note>
      <NavRow onBack={onBack} onNext={go} nextLabel={busy?'🔍 بتحلل...':'🔍 حلّل ←'} disabled={!state.code.trim()||busy} T={Th}/>
    </div>
  );
}

function S_Analysis({state,upd,onNext,onBack,T}){
  const Th=T||DARK;
  const a=state.analysis||{}, vars=a.variables||[];
  const[nv,setNv]=useState({name:'',label:'',unit:''});
  const add=()=>{if(!nv.name.trim())return;upd('analysis',{...a,variables:[...vars,{...nv}]});setNv({name:'',label:'',unit:''});};
  const del=i=>{const v=[...vars];v.splice(i,1);upd('analysis',{...a,variables:v});};
  return(
    <div>
      <Title icon="🔍" title="نتيجة التحليل" sub={a.source==='ai'?'✨ AI ناجح':'⚙️ Regex — تقدر تضيف يدوياً'} T={Th}/>
      <div style={{background:Th.sf,border:'1px solid '+Th.bd,borderRadius:11,padding:13,marginBottom:11}}>
        <div style={{display:'flex',gap:16,flexWrap:'wrap',marginBottom:10}}>
          {[['البورد',a.boardName||'—'],['WiFi',a.wifiLib||'—'],['HTTP',a.httpLib||'—']].map(([k,v])=>(
            <div key={k}><div style={{color:Th.mt,fontSize:10,marginBottom:2}}>{k}</div><div style={{color:G,fontFamily:'monospace',fontWeight:700,fontSize:12}}>{v}</div></div>
          ))}
        </div>
        <div style={{color:Th.tx,fontWeight:700,marginBottom:6,fontSize:12,direction:'rtl',fontFamily:'"Cairo",sans-serif'}}>المتغيرات ({vars.length})</div>
        {vars.length===0&&<div style={{color:Th.mt,fontSize:12,marginBottom:6,direction:'rtl',fontFamily:'"Cairo",sans-serif'}}>لم يتم اكتشاف متغيرات — أضف يدوياً ↓</div>}
        {vars.map((v,i)=>(
          <div key={i} style={{display:'flex',alignItems:'center',gap:8,background:Th.card,border:'1px solid '+Th.bd,borderRadius:8,padding:'6px 10px',marginBottom:4}}>
            <span style={{color:G,fontFamily:'monospace',flex:1,fontSize:11}}>{v.name}</span>
            <span style={{color:Th.mt,fontSize:10}}>{v.unit}</span>
            <button onClick={()=>del(i)} style={{background:'transparent',border:'none',color:'#f87171',cursor:'pointer',fontSize:14}}>✕</button>
          </div>
        ))}
        <div style={{display:'flex',gap:6,marginTop:8,flexWrap:'wrap'}}>
          {[['name','variable_name',2],['label','Label',1],['unit','°C',1]].map(([k,ph,f])=>(
            <input key={k} value={nv[k]} onChange={e=>setNv(p=>({...p,[k]:e.target.value}))} placeholder={ph}
              style={{flex:f,minWidth:60,padding:'5px 8px',background:'#050b05',border:'1px solid '+Th.bd,borderRadius:7,color:Th.tx,fontSize:11,fontFamily:'monospace',outline:'none'}}/>
          ))}
          <button onClick={add} style={{background:GF,border:'1px solid '+G,color:G,borderRadius:7,padding:'5px 16px',cursor:'pointer',fontSize:14,fontWeight:900}}>+</button>
        </div>
      </div>
      <div style={{display:'flex',gap:9,alignItems:'center',flexWrap:'wrap'}}>
        <label style={{color:Th.mt,fontSize:12,direction:'rtl',fontFamily:'"Cairo",sans-serif'}}>اسم قاعدة البيانات:</label>
        <input value={state.dbName} onChange={e=>upd('dbName',e.target.value)}
          style={{padding:'7px 12px',background:'#050b05',border:'1px solid '+Th.bd,borderRadius:8,color:G,fontSize:13,fontFamily:'monospace',outline:'none',minWidth:150}}/>
      </div>
      <NavRow onBack={onBack} onNext={onNext} disabled={vars.length===0} nextLabel="التالي ←" T={Th}/>
    </div>
  );
}

/* PHASE 1 — SSMS */
function S_SSMS_Vid({onNext,onBack,T}){return <VideoScreen icon="🎬" title="شوف الفيديو أولاً" sub="بيشرح ازاي تحمل SQL Server" vid="PkrfTxWhERM" time="~15 دقيقة" onNext={onNext} onBack={onBack} T={T}/>;}

function S_SSMS1({onNext,onBack,T}){
  const Th=T||DARK;
  return(
    <div>
      <Title icon="🌐" title="حمّل SQL Server Express" time="~5 دقائق" T={Th}/>
      <Note T={Th}>🔗 https://www.microsoft.com/en-us/sql-server/sql-server-downloads</Note>
      <div style={{marginTop:16}}>
        <Win title="SQL Server Downloads" w={420}>
          <div style={{textAlign:'center'}}>
            <div style={{fontSize:13,fontWeight:700,color:'#c00',marginBottom:11}}>SQL Server 2022 Downloads</div>
            <div style={{display:'flex',justifyContent:'center',gap:12}}>
              {[{n:'Developer',h:false},{n:'Express',d:'Free ✓',h:true}].map(o=>(
                <div key={o.n} style={{border:o.h?'3px solid #e81123':'1px solid #ccc',borderRadius:7,padding:'11px 13px',width:110,background:o.h?'#fff0f0':'#fafafa',boxShadow:o.h?'0 0 0 3px #e8112330':'',textAlign:'center'}}>
                  <div style={{fontWeight:700,fontSize:12,color:o.h?'#c00':'#333',marginBottom:4}}>{o.n}</div>
                  {o.d&&<div style={{fontSize:10,color:'#666',marginBottom:7}}>{o.d}</div>}
                  <div style={{background:o.h?'#c00':'#ddd',color:'white',padding:'3px',borderRadius:3,fontSize:10,fontWeight:700}}>Download now</div>
                </div>
              ))}
            </div>
          </div>
        </Win>
        <RedArrow label='اضغط "Download now" تحت Express'/>
      </div>
      <NavRow onBack={onBack} onNext={onNext} T={Th}/>
    </div>
  );
}

function S_SSMS2({onNext,onBack,T}){
  const Th=T||DARK;
  return(
    <div>
      <Title icon="⚙️" title='اختار "Basic"' time="~10 دقائق" T={Th}/>
      <div style={{marginTop:16}}>
        <Win title="SQL Server 2022 Setup" w={380}>
          <div style={{textAlign:'center',color:'#555',fontSize:11,marginBottom:11}}>Select an installation type</div>
          <div style={{display:'flex',justifyContent:'center',gap:9}}>
            {[{n:'Basic',ic:'📦',h:true},{n:'Custom',ic:'🔧',h:false},{n:'Media',ic:'💾',h:false}].map(o=>(
              <div key={o.n} style={{border:o.h?'3px solid #e81123':'1px solid #ccc',borderRadius:6,padding:'11px 7px',width:78,textAlign:'center',background:o.h?'#e8f4ff':'#fafafa',boxShadow:o.h?'0 0 0 3px #e8112330':''}}>
                <div style={{fontSize:20,marginBottom:3}}>{o.ic}</div>
                <div style={{fontWeight:o.h?800:400,fontSize:10,color:o.h?'#0067c0':'#555'}}>{o.n}</div>
              </div>
            ))}
          </div>
        </Win>
        <RedArrow label='اختار "Basic"'/>
      </div>
      <NavRow onBack={onBack} onNext={onNext} nextLabel="خلص التثبيت ←" T={Th}/>
    </div>
  );
}

function S_SSMS3({onNext,onBack,T}){
  const Th=T||DARK;
  return(
    <div>
      <Title icon="🗄️" title="حمّل SSMS" time="~5 دقائق" T={Th}/>
      <Note T={Th}>🔗 https://learn.microsoft.com/en-us/sql/ssms/download-sql-server-management-studio-ssms</Note>
      <div style={{marginTop:16}}>
        <Win title="SSMS Setup" w={380}>
          <div style={{display:'flex',gap:12,alignItems:'flex-start'}}>
            <div style={{fontSize:36}}>🗄️</div>
            <div>
              <div style={{fontWeight:700,fontSize:13,marginBottom:4}}>SQL Server Management Studio</div>
              <div style={{fontSize:11,color:'#666',marginBottom:11}}>Ready to install.</div>
              <WBtn label="Install" primary red/>
            </div>
          </div>
        </Win>
        <RedArrow label='اضغط "Install"'/>
      </div>
      <NavRow onBack={onBack} onNext={onNext} nextLabel="تم ←" T={Th}/>
    </div>
  );
}

function S_SSMS4({onNext,onBack,T}){
  const Th=T||DARK;
  return(
    <div>
      <Title icon="🔌" title="افتح SSMS — اتصل بالـ Server" time="~2 دقيقة" T={Th}/>
      <div style={{marginTop:16}}>
        <Win title="Connect to Server" w={320}>
          <div style={{fontWeight:700,fontSize:13,marginBottom:11}}>Connect to Server</div>
          {[['Server type','Database Engine'],['Authentication','Windows Authentication']].map(([l,v])=>(
            <div key={l} style={{marginBottom:8}}>
              <div style={{fontSize:10,color:'#555',marginBottom:2}}>{l}</div>
              <div style={{background:'white',border:'1px solid #aaa',borderRadius:3,padding:'4px 7px',fontSize:11}}>{v}</div>
            </div>
          ))}
          <div style={{marginBottom:12}}>
            <div style={{fontSize:10,color:'#555',marginBottom:2}}>Server name</div>
            <div style={{border:'3px solid #e81123',borderRadius:3,boxShadow:'0 0 0 3px #e8112330'}}>
              <div style={{background:'white',padding:'4px 7px',fontFamily:'monospace',color:'#0067c0',fontWeight:700,fontSize:11}}>(local)</div>
            </div>
          </div>
          <div style={{display:'flex',justifyContent:'flex-end',gap:7}}>
            <WBtn label="Cancel"/>
            <WBtn label="Connect" primary red/>
          </div>
        </Win>
        <RedArrow label="Server name: (local) → Connect"/>
      </div>
      <Note T={Th}>✅ لو ما اتصلتش: Win+R → services.msc → SQL Server → Start</Note>
      <NavRow onBack={onBack} onNext={onNext} nextLabel="اتصلت ←" T={Th}/>
    </div>
  );
}

function S_SA({state,upd,onNext,onBack,T}){
  const Th=T||DARK;
  return(
    <div>
      <Title icon="🔑" title="تفعيل SA Login وضبط كلمة السر" sub="خطوة مهمة جداً — بدونها الـ API مش هيتصل" time="~5 دقائق" T={Th}/>
      <Steps items={[
        {t:'كليك يمين على اسم السيرفر',d:'في Object Explorer → Properties'},
        {t:'Security → غيّر الـ Authentication',d:'SQL Server and Windows Authentication mode → OK'},
        {t:'افتح SA Properties',d:'Security → Logins → كليك يمين على "sa" → Properties'},
        {t:'حط كلمة السر',d:'Password: اكتب كلمة سر مثلاً Admin@1234 — Confirm نفسها'},
        {t:'فعّل SA',d:'Status من اليسار → Login: Enabled → OK'},
        {t:'Restart SQL Server',d:'Win+R → services.msc → SQL Server → كليك يمين → Restart'},
      ]} T={Th}/>
      <div style={{background:Th.sf,border:'2px solid '+G+'40',borderRadius:11,padding:14,marginBottom:10}}>
        <div style={{color:G,fontWeight:700,fontSize:13,marginBottom:8,direction:'rtl',fontFamily:'"Cairo",sans-serif'}}>📝 دخّل كلمة السر اللي اخترتها:</div>
        <input value={state.dbPass} onChange={e=>upd('dbPass',e.target.value)} placeholder="مثال: Admin@1234"
          style={{width:'100%',padding:'10px 13px',background:'#050b05',border:'2px solid '+G,borderRadius:9,color:G,fontSize:14,fontFamily:'monospace',outline:'none',boxSizing:'border-box'}}/>
        <div style={{color:Th.mt,fontSize:11,marginTop:5,direction:'rtl',fontFamily:'"Cairo",sans-serif'}}>⚠️ دي هتتحط تلقائياً في appsettings.json</div>
      </div>
      <NavRow onBack={onBack} onNext={onNext} disabled={!state.dbPass.trim()} nextLabel="تم ←" T={Th}/>
    </div>
  );
}

/* PHASE 2 — DB */
function S_DB1({onNext,onBack,T}){
  const Th=T||DARK;
  return(
    <div>
      <Title icon="📝" title="افتح New Query في SSMS" time="~1 دقيقة" T={Th}/>
      <div style={{marginTop:16}}>
        <Win title="Microsoft SQL Server Management Studio" w={420}>
          <div style={{background:'#2d2d2d',padding:'4px 7px',display:'flex',gap:10,fontSize:10,color:'#ccc'}}>
            {['File','Edit','Query','Tools'].map(m=><span key={m} style={{padding:'2px 4px'}}>{m}</span>)}
          </div>
          <div style={{background:'#3c3c3c',padding:'5px 7px',display:'flex',gap:6}}>
            <div style={{border:'3px solid #e81123',borderRadius:3,boxShadow:'0 0 0 3px #e8112330',background:'#e8f4ff',padding:'4px 11px',fontSize:10,fontFamily:'monospace',color:'#0067c0',fontWeight:700}}>📄 New Query</div>
            <div style={{background:'#555',padding:'4px 10px',borderRadius:3,fontSize:10,color:'#ccc'}}>▶ Execute</div>
          </div>
          <div style={{padding:14,background:'#f5f5f5'}}>
            <div style={{background:'white',border:'1px solid #ddd',borderRadius:3,padding:9,fontFamily:'monospace',fontSize:10,color:'#aaa'}}>-- SQL هنا...</div>
          </div>
        </Win>
        <RedArrow label='اضغط "New Query"'/>
      </div>
      <NavRow onBack={onBack} onNext={onNext} T={Th}/>
    </div>
  );
}

function S_DB2({state,onNext,onBack,T}){
  const Th=T||DARK;
  const vars=(state.analysis&&state.analysis.variables)||[];
  return(
    <div>
      <Title icon="📊" title="انسخ وشغّل الـ SQL Script" sub="انسخ → الصق في SSMS → F5" time="~2 دقيقة" T={Th}/>
      <CB code={genSQL(vars,state.dbName)} fn={state.dbName+'.sql'} T={Th}/>
      <Steps items={[{t:'انسخ الكود بزرار Copy',d:''},{t:'الصقه في New Query في SSMS',d:''},{t:'اضغط F5 أو Execute',d:''},{t:'هتشوف: ✓ '+state.dbName+' created.',d:''}]} T={Th}/>
      <NavRow onBack={onBack} onNext={onNext} nextLabel="تم ←" T={Th}/>
    </div>
  );
}

function S_API_Vid({onNext,onBack,T}){return <VideoScreen icon="🎬" title="فيديو شرح ASP.NET Web API" sub="شوفه قبل VS" vid="cBVI3YVXktY" time="~20 دقيقة" onNext={onNext} onBack={onBack} T={T}/>;}

/* PHASE 3 — VS Setup */
function S_VS1({onNext,onBack,T}){
  const Th=T||DARK;
  return(
    <div>
      <Title icon="🌐" title="حمّل Visual Studio Community" sub="مجاني" time="~45 دقيقة" T={Th}/>
      <Note T={Th}>🔗 https://visualstudio.microsoft.com/vs/community/</Note>
      <div style={{marginTop:16}}>
        <Win title="Visual Studio Community 2022" w={400}>
          <div style={{textAlign:'center'}}>
            <div style={{fontSize:13,fontWeight:700,color:'#5c2d91',marginBottom:6}}>Visual Studio Community 2022</div>
            <div style={{fontSize:10,color:'#666',marginBottom:12}}>Free for students.</div>
            <WBtn label="⬇ Download Visual Studio" primary red/>
          </div>
        </Win>
        <RedArrow label='اضغط "Download Visual Studio"'/>
      </div>
      <Note type="w" T={Th}>⏳ التحميل والتثبيت هياخد 45 دقيقة</Note>
      <NavRow onBack={onBack} onNext={onNext} T={Th}/>
    </div>
  );
}

function S_VS2({onNext,onBack,T}){
  const Th=T||DARK;
  return(
    <div>
      <Title icon="📦" title='اختار Workload — ASP.NET' time="~2 دقيقة" T={Th}/>
      <div style={{marginTop:16}}>
        <Win title="Visual Studio Installer" w={420}>
          <div style={{background:'#252526',padding:'6px 10px'}}><span style={{color:'white',fontSize:11,fontWeight:600}}>🟣 Workloads</span></div>
          <div style={{padding:10,background:'#f5f5f5'}}>
            {[{l:'ASP.NET and web development',c:true,h:true},{l:'.NET desktop development',c:false,h:false}].map(o=>(
              <div key={o.l} style={{border:o.h?'3px solid #e81123':'1px solid #ddd',borderRadius:5,padding:'8px 10px',marginBottom:5,background:o.h?'#fffde7':'white',boxShadow:o.h?'0 0 0 3px #e8112330':''}}>
                <WCheck label={o.l} checked={o.c} highlight={o.h}/>
              </div>
            ))}
            <div style={{display:'flex',justifyContent:'flex-end',marginTop:8}}><WBtn label="Install" primary red/></div>
          </div>
        </Win>
        <RedArrow label='✓ ASP.NET ← اضغط Install'/>
      </div>
      <NavRow onBack={onBack} onNext={onNext} nextLabel="تم ←" T={Th}/>
    </div>
  );
}

function S_VS3({onNext,onBack,T}){
  const Th=T||DARK;
  return(
    <div>
      <Title icon="✨" title="Create a new project" time="~2 دقيقة" T={Th}/>
      <div style={{marginTop:16}}>
        <Win title="Visual Studio 2022" w={400}>
          <div style={{background:'#1e1e2e',padding:16,minHeight:120}}>
            <div style={{color:'#c8c8c8',fontSize:13,fontWeight:700,marginBottom:10}}>Get started</div>
            {[{ic:'📂',l:'Open a project',h:false},{ic:'✨',l:'Create a new project',h:true},{ic:'💻',l:'Continue without code',h:false}].map(o=>(
              <div key={o.l} style={{display:'flex',alignItems:'center',gap:9,padding:'7px 8px',marginBottom:2,background:o.h?'#264f78':'transparent',border:o.h?'2px solid #e81123':'2px solid transparent',borderRadius:5}}>
                <span style={{fontSize:14}}>{o.ic}</span>
                <span style={{color:o.h?'white':'#aaa',fontSize:11}}>{o.l}</span>
              </div>
            ))}
          </div>
        </Win>
        <RedArrow label='اضغط "Create a new project"'/>
      </div>
      <NavRow onBack={onBack} onNext={onNext} T={Th}/>
    </div>
  );
}

function S_VS4({onNext,onBack,T}){
  const Th=T||DARK;
  return(
    <div>
      <Title icon="🔍" title="ابحث عن ASP.NET Core Web API" time="~1 دقيقة" T={Th}/>
      <div style={{marginTop:16}}>
        <Win title="Create a new project" w={400}>
          <div style={{padding:14,background:'#f5f5f5'}}>
            <div style={{border:'3px solid #e81123',borderRadius:3,boxShadow:'0 0 0 3px #e8112330',marginBottom:10}}>
              <input readOnly value="web api" style={{width:'100%',padding:'5px 8px',border:'none',outline:'none',fontSize:11,fontFamily:'monospace',boxSizing:'border-box'}}/>
            </div>
            <div style={{border:'2px solid #0067c0',borderRadius:6,padding:'9px',background:'#e8f4ff',marginBottom:10}}>
              <div style={{display:'flex',alignItems:'center',gap:9}}>
                <div style={{fontSize:24}}>🌐</div>
                <div>
                  <div style={{fontWeight:700,fontSize:11,color:'#0067c0'}}>ASP.NET Core Web API</div>
                  <div style={{fontSize:9,color:'#555',marginTop:2}}>RESTful HTTP services using C#</div>
                </div>
              </div>
            </div>
            <div style={{display:'flex',justifyContent:'flex-end',gap:6}}><WBtn label="Back"/><WBtn label="Next" primary red/></div>
          </div>
        </Win>
        <RedArrow label='اختار ASP.NET Core Web API ← Next'/>
      </div>
      <NavRow onBack={onBack} onNext={onNext} T={Th}/>
    </div>
  );
}

function S_VS5({state,upd,onNext,onBack,T}){
  const Th=T||DARK;
  const projName=state.projName||'SmartFarmAPI';
  return(
    <div>
      <Title icon="⚙️" title="ضبط المشروع" sub="اكتب اسم المشروع أو اتركه SmartFarmAPI" time="~1 دقيقة" T={Th}/>

      {/* Project name input */}
      <div style={{background:Th.sf,border:'2px solid '+G+'40',borderRadius:11,padding:14,marginBottom:14}}>
        <div style={{color:G,fontWeight:700,fontSize:13,marginBottom:8,direction:'rtl',fontFamily:'"Cairo",sans-serif'}}>📝 اسم المشروع في VS:</div>
        <input value={projName} onChange={e=>{
          // Only allow valid C# namespace chars
          const v=e.target.value.replace(/[^a-zA-Z0-9_]/g,'');
          upd('projName',v||'SmartFarmAPI');
        }} placeholder="SmartFarmAPI"
          style={{width:'100%',padding:'10px 13px',background:'#050b05',border:'2px solid '+G,borderRadius:9,color:G,fontSize:15,fontFamily:'monospace',outline:'none',boxSizing:'border-box'}}/>
        <div style={{color:Th.mt,fontSize:11,marginTop:5,direction:'rtl',fontFamily:'"Cairo",sans-serif'}}>
          ⚠️ أحرف إنجليزية وأرقام وunderscore فقط — بدون مسافات أو رموز. هيتحفظ تلقائياً في الكود.
        </div>
      </div>

      <div style={{marginTop:16}}>
        <Win title="Configure your new project" w={380}>
          <div style={{padding:14,background:'#f5f5f5'}}>
            {[['Project name',projName,true],['.NET Framework','.NET 8.0 (Long Term Support)',true]].map(([l,v,h])=>(
              <div key={l} style={{marginBottom:8}}>
                <div style={{fontSize:10,color:'#555',marginBottom:2}}>{l}</div>
                <div style={{border:h?'3px solid #e81123':'1px solid #aaa',borderRadius:3,boxShadow:h?'0 0 0 3px #e8112330':''}}>
                  <div style={{padding:'4px 7px',fontFamily:'monospace',fontSize:11,color:'#0067c0',fontWeight:700}}>{v}</div>
                </div>
              </div>
            ))}
            <WCheck label="✓ Use controllers" checked={true}/>
            <WCheck label="✓ Enable OpenAPI support" checked={true}/>
            <div style={{display:'flex',justifyContent:'flex-end',marginTop:9}}><WBtn label="Create" primary red/></div>
          </div>
        </Win>
        <RedArrow label={projName+' | .NET 8.0 → Create'}/>
      </div>
      <NavRow onBack={onBack} onNext={onNext} T={Th}/>
    </div>
  );
}

function S_VS6({onNext,onBack,T}){
  const Th=T||DARK;
  return(
    <div>
      <Title icon="📦" title="حمّل NuGet Package" sub="Tools → NuGet Package Manager → Package Manager Console" time="~2 دقيقة" T={Th}/>
      <div style={{marginTop:16}}>
        <Win title="Package Manager Console" w={420}>
          <div style={{background:'#1e1e1e',padding:'4px 8px',fontSize:9,color:'#888',borderBottom:'1px solid #333'}}>Tools › NuGet Package Manager › <span style={{color:'white'}}>Package Manager Console</span></div>
          <div style={{background:'#1e1e1e',padding:11,minHeight:60}}>
            <div style={{color:'#9cdcfe',fontFamily:'monospace',fontSize:10,marginBottom:6}}>PM{'>'} _</div>
            <div style={{border:'3px solid #e81123',borderRadius:3,boxShadow:'0 0 0 3px #e8112330',display:'inline-block'}}>
              <div style={{padding:'5px 11px',fontFamily:'monospace',fontSize:10,color:'#bbf7d0',background:'#1e1e1e'}}>Install-Package Microsoft.Data.SqlClient</div>
            </div>
          </div>
        </Win>
        <RedArrow label="الصق الأمر → Enter"/>
      </div>
      <CB code="Install-Package Microsoft.Data.SqlClient" fn="Package Manager Console" T={Th}/>
      <NavRow onBack={onBack} onNext={onNext} T={Th}/>
    </div>
  );
}

/* PHASE 4 — API Files */
const API_STEPS=[
  [{t:'افتح Program.cs',d:'دوبل كليك على Program.cs في Solution Explorer'},{t:'Ctrl+A ثم Delete',d:'احذف كل الكود'},{t:'الصق ↓ ثم Ctrl+S',d:'انسخ والصق'}],
  [{t:'افتح appsettings.json',d:'دوبل كليك على appsettings.json'},{t:'Ctrl+A ثم Delete',d:'احذف كل الكود'},{t:'الصق ↓ ثم Ctrl+S',d:'انسخ والصق — كلمة السر موجودة تلقائياً'}],
  [{t:'عمل فولدر Models',d:'كليك يمين على SmartFarmAPI → Add → New Folder → اكتب: Models'},{t:'إضافة SensorReading.cs',d:'كليك يمين على Models → Add → Class → اكتب: SensorReading.cs → Add'},{t:'Ctrl+A ثم Delete ثم الصق ↓',d:'احذف الكود الموجود والصق الكود'}],
  [{t:'احذف الملفات القديمة',d:'كليك يمين على WeatherForecastController.cs → Delete. وكمان WeatherForecast.cs → Delete'},{t:'إضافة Controller',d:'كليك يمين على Controllers → Add → Class → اكتب: SensorReadingsController.cs → Add'},{t:'Ctrl+A ثم Delete ثم الصق ↓',d:'احذف الكود والصق الكود الجديد ثم Ctrl+Shift+S'}],
];

function S_LaunchSettings({onNext,onBack,T}){
  const Th=T||DARK;
  return(
    <div>
      <Title icon="🔐" title="إصلاح مشكلة HTTPS" sub="بدون ده الـ ESP مش هيتصل + لازم تعمله قبل F5" time="~2 دقيقة" T={Th}/>
      <Note type="w" T={Th}>⚠️ VS بيشغّل الـ API على HTTPS بالـ default — والـ ESP لا يدعم HTTPS فبيطلع ✗ HTTP -1</Note>
      <Steps items={[
        {t:'افتح فولدر Properties',d:'في Solution Explorer كليك على السهم بجانب SmartFarmAPI → فولدر Properties'},
        {t:'افتح launchSettings.json',d:'دوبل كليك على launchSettings.json'},
        {t:'Ctrl+A ثم Delete',d:'احذف كل الكود الموجود'},
        {t:'الصق الكود ↓ ثم Ctrl+S',d:'انسخ الكود والصقه'},
        {t:'اختار profile "http" من زرار التشغيل',d:'بجانب زرار ▶ الأخضر في VS فيه سهم ↓ — اضغطه واختار "http" مش "https" أو "IIS Express"'},
      ]} T={Th}/>
      <CB code={genLaunchSettings()} fn="Properties/launchSettings.json" T={Th}/>
      <Note T={Th}>✅ بكده الـ API هيشتغل على http://0.0.0.0:5000 — بدون HTTPS — والـ ESP يقدر يتصل</Note>
      <NavRow onBack={onBack} onNext={onNext} T={Th}/>
    </div>
  );
}

function S_API0({state,onNext,onBack,T}){
  const Th=T||DARK;
  const proj=state.projName||'SmartFarmAPI';
  return(
    <div>
      <Title icon="📄" title="1/4 — Program.cs" sub={'استبدل كل الكود — 0.0.0.0 عشان الـ ESP يتصل | مشروع: '+proj} T={Th}/>
      <Note T={Th}>💡 السطر المهم: UseUrls("http://0.0.0.0:5000") — بيقول للـ API يسمع من أي جهاز مش بس localhost</Note>
      <Steps items={API_STEPS[0]} T={Th}/>
      <CB code={genProgramCs()} fn="Program.cs" T={Th}/>
      <NavRow onBack={onBack} onNext={onNext} T={Th}/>
    </div>
  );
}
function S_API1({state,onNext,onBack,T}){
  const Th=T||DARK;
  const warn='⚠️ كلمة السر في الكود: "'+(state.dbPass||'YourPassword123')+'" — تأكد إنها نفس كلمة SA';
  return(<div><Title icon="⚙️" title="2/4 — appsettings.json" sub="كلمة السر موجودة تلقائياً" T={Th}/><Steps items={API_STEPS[1]} T={Th}/><CB code={genSettings(state.dbName,state.dbPass||'YourPassword123')} fn="appsettings.json" T={Th}/><Note type="w" T={Th}>{warn}</Note><NavRow onBack={onBack} onNext={onNext} T={Th}/></div>);
}
function S_API2({state,onNext,onBack,T}){
  const Th=T||DARK;
  const vars=(state.analysis&&state.analysis.variables)||[];
  const proj=state.projName||'SmartFarmAPI';
  return(<div><Title icon="🏗️" title="3/4 — Models/SensorReading.cs" sub={'عمل فولدر Models | '+proj} T={Th}/><Steps items={API_STEPS[2]} T={Th}/><CB code={genModel(vars,proj)} fn="Models/SensorReading.cs" T={Th}/><Note T={Th}>💡 كل property في الـ Model لازم يطابق اسم الـ column في SQL بالضبط — اتعمل تلقائياً</Note><NavRow onBack={onBack} onNext={onNext} T={Th}/></div>);
}
function S_API3({state,onNext,onBack,T}){
  const Th=T||DARK;
  const vars=(state.analysis&&state.analysis.variables)||[];
  const proj=state.projName||'SmartFarmAPI';
  return(<div><Title icon="🎮" title="4/4 — SensorReadingsController.cs" sub="احذف WeatherForecastController" T={Th}/><Steps items={API_STEPS[3]} T={Th}/><CB code={genController(vars,proj)} fn="Controllers/SensorReadingsController.cs" T={Th}/><Note T={Th}>💡 الـ Controller بيستقبل JSON من الـ ESP — أسماء المفاتيح في JSON لازم تطابق أسماء الـ columns في SQL</Note><NavRow onBack={onBack} onNext={onNext} T={Th}/></div>);
}

/* PHASE 5 — NETWORK SETUP (all from App2) ──────────────── */
function S_Net1({onNext,onBack,T}){
  const Th=T||DARK;
  return(
    <div>
      <Title icon="📡" title="إعداد الشبكة" sub="الـ ESP والـ API لازم يكونوا على نفس الشبكة" time="~3 دقائق" T={Th}/>
      <div style={{background:Th.sf,border:'1px solid '+Th.bd,borderRadius:12,padding:16,marginBottom:14}}>
        <div style={{color:G,fontWeight:700,fontSize:13,marginBottom:12,direction:'rtl',fontFamily:'"Cairo",sans-serif'}}>المطلوب: الـ ESP والـ API على نفس الشبكة</div>
        <InfoRow icon="📱" text="شغّل Hotspot من موبايل أو لابتوب ثاني — مش من نفس اللابتوب اللي عليه الـ API" T={Th}/>
        <InfoRow icon="💻" text="وصّل اللابتوب اللي عليه الـ API على نفس الـ Hotspot ده" T={Th}/>
        <InfoRow icon="📡" text="الـ ESP32 هيتوصل بنفس الـ Hotspot في الكود" T={Th}/>
        <InfoRow icon="📶" text="تأكد إن الـ Hotspot على نطاق 2.4GHz مش 5GHz — الـ ESP32 مش بيدعم 5GHz" warn T={Th}/>
      </div>
      <div style={{background:'#fef08a10',border:'1px solid #fef08a40',borderRadius:12,padding:16,marginBottom:14}}>
        <div style={{color:'#fef08a',fontWeight:700,fontSize:13,marginBottom:10,direction:'rtl',fontFamily:'"Cairo",sans-serif'}}>⚠️ تنبيهات الـ 5GHz</div>
        <InfoRow icon="⚠️" text="الـ ESP32 لا يدعم شبكات 5GHz — لو الـ Hotspot على 5GHz مش هيتصل خالص" warn T={Th}/>
        <InfoRow icon="📱" text="على الموبايل: Settings → Hotspot → Band → اختار 2.4GHz" warn T={Th}/>
        <InfoRow icon="💻" text="على الـ Windows: Settings → Mobile Hotspot → Edit → Network Band → 2.4GHz" warn T={Th}/>
      </div>
      <NavRow onBack={onBack} onNext={onNext} nextLabel="فهمت، التالي ←" T={Th}/>
    </div>
  );
}

function S_Net2({onNext,onBack,T}){
  const Th=T||DARK;
  return(
    <div>
      <Title icon="🔒" title="أغلق الـ VPN" sub="الـ VPN يسبب connection refused حتى لو كل حاجة تانية صح" time="~1 دقيقة" T={Th}/>
      <div style={{background:'#fef08a10',border:'1px solid #fef08a40',borderRadius:12,padding:16,marginBottom:14}}>
        <InfoRow icon="🔴" text="أغلق الـ VPN على اللابتوب اللي عليه الـ API" warn T={Th}/>
        <InfoRow icon="🔴" text="أغلق الـ VPN على الجهاز اللي بيعمل الـ Hotspot" warn T={Th}/>
        <InfoRow icon="✅" text="تأكد إن مفيش VPN شغال على أي جهاز في الشبكة" T={Th}/>
      </div>
      <Note type="w" T={Th}>⚠️ الـ VPN بيغير الـ routing ويمنع الاتصال حتى لو IP وFirewall صح</Note>
      <NavRow onBack={onBack} onNext={onNext} nextLabel="أغلقت الـ VPN ←" T={Th}/>
    </div>
  );
}

function S_Net3({onNext,onBack,T}){
  const Th=T||DARK;
  return(
    <div>
      <Title icon="📱" title="شغّل الـ Hotspot الآن" time="~2 دقيقة" T={Th}/>
      <div style={{background:Th.sf,border:'1px solid '+Th.bd,borderRadius:12,padding:16,marginBottom:14}}>
        <InfoRow icon="1️⃣" text="شغّل الـ Hotspot من الموبايل أو اللابتوب الثاني" T={Th}/>
        <InfoRow icon="2️⃣" text="وصّل اللابتوب اللي عليه الـ API على الـ Hotspot" T={Th}/>
        <InfoRow icon="3️⃣" text="انتظر لحد ما يتصل" T={Th}/>
      </div>
      <Note type="w" T={Th}>⚠️ مهم: الـ IP بيتغير كل ما تفتح شبكة جديدة — لازم تاخد الـ IP بعد ما تتصل على الـ Hotspot</Note>
      <NavRow onBack={onBack} onNext={onNext} nextLabel="اتصلت على الـ Hotspot ←" T={Th}/>
    </div>
  );
}

function S_Net4({state,upd,onNext,onBack,T}){
  const Th=T||DARK;
  const[ipRaw,setIpRaw]=useState(state.ipRaw||'');
  const[foundIPs,setFoundIPs]=useState([]);
  const[selectedIP,setSelectedIP]=useState(state.localIP&&state.localIP!=='192.168.1.100:5000'?state.localIP.replace(':5000',''):'');
  const[manualIP,setManualIP]=useState('');
  const[showManual,setShowManual]=useState(false);

  const doExtract=()=>{
    const found=extractAllIPv4(ipRaw);
    setFoundIPs(found);
    if(found.length===1){setSelectedIP(found[0]);}
    else if(found.length===0){
      // Try to parse as raw IP
      const direct=ipRaw.trim().replace(/\s+/g,'');
      if(/^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(direct)){
        setFoundIPs([direct]);setSelectedIP(direct);
      } else {
        setFoundIPs([]);setSelectedIP('');
        setShowManual(true);
      }
    }
  };

  const confirmAndNext=()=>{
    const ip=selectedIP||manualIP.trim();
    if(!ip)return;
    upd('localIP',ip+':5000');
    upd('ipRaw',ipRaw);
    onNext();
  };

  return(
    <div>
      <Title icon="🔍" title="استخراج الـ IP" sub="افتح cmd → ipconfig → الصق هنا" time="~2 دقيقة" T={Th}/>
      <div style={{background:Th.sf,border:'1px solid '+Th.bd,borderRadius:12,padding:16,marginBottom:14}}>
        <div style={{color:Th.tx,fontWeight:700,marginBottom:10,fontSize:13,direction:'rtl',fontFamily:'"Cairo",sans-serif'}}>افتح cmd على اللابتوب اللي عليه الـ API واكتب:</div>
        <div style={{background:'#000',padding:12,borderRadius:8,fontFamily:'monospace',marginBottom:12,display:'flex',justifyContent:'space-between',alignItems:'center'}}>
          <code style={{color:G,fontSize:18}}>ipconfig</code>
          <CopyBtn text="ipconfig" T={Th}/>
        </div>
        <div style={{color:Th.mt,fontSize:13,direction:'rtl',fontFamily:'"Cairo",sans-serif'}}>انسخ كل النص اللي بيطلع والصقه هنا:</div>
      </div>

      <div style={{marginBottom:14}}>
        <textarea value={ipRaw} onChange={e=>{setIpRaw(e.target.value);setFoundIPs([]);setSelectedIP('');}}
          placeholder={"الصق نتيجة ipconfig هنا...\nأو اكتب الـ IP مباشرة مثال: 192.168.137.1"}
          style={{width:'100%',height:110,padding:10,background:'#050b05',border:'1px solid '+Th.bd,borderRadius:9,color:'#bbf7d0',fontSize:12,fontFamily:'monospace',lineHeight:1.5,resize:'vertical',outline:'none',boxSizing:'border-box'}}/>
        <button onClick={doExtract} disabled={!ipRaw.trim()} style={{width:'100%',marginTop:8,background:'linear-gradient(135deg,'+G+','+GD+')',color:'#001a00',border:'none',borderRadius:8,padding:'10px',fontSize:14,fontWeight:800,cursor:ipRaw.trim()?'pointer':'not-allowed',fontFamily:'monospace',opacity:ipRaw.trim()?1:0.4}}>
          🔍 استخرج الـ IP
        </button>
      </div>

      {/* Show all found IPs as cards for user to pick */}
      {foundIPs.length>0&&(
        <div style={{background:Th.sf,border:'1px solid '+Th.bd,borderRadius:12,padding:14,marginBottom:14}}>
          <div style={{color:G,fontWeight:700,fontSize:13,marginBottom:10,direction:'rtl',fontFamily:'"Cairo",sans-serif'}}>
            {foundIPs.length===1?'✅ تم العثور على IP:':'🔎 تم العثور على أكتر من IP — اختار الصح:'}
          </div>
          {foundIPs.map(ip=>(
            <div key={ip} onClick={()=>setSelectedIP(ip)}
              style={{display:'flex',alignItems:'center',justifyContent:'space-between',background:selectedIP===ip?GF:Th.card,border:'2px solid '+(selectedIP===ip?G:Th.bd),borderRadius:9,padding:'10px 14px',marginBottom:8,cursor:'pointer',transition:'all .2s'}}>
              <div style={{display:'flex',alignItems:'center',gap:10}}>
                <div style={{width:16,height:16,borderRadius:'50%',background:selectedIP===ip?G:Th.bd,border:'2px solid '+(selectedIP===ip?G:Th.mt),flexShrink:0}}/>
                <span style={{color:G,fontFamily:'monospace',fontSize:15,fontWeight:700}}>{ip}</span>
              </div>
              <span style={{color:Th.mt,fontSize:11,fontFamily:'"Cairo",sans-serif'}}>
                {ip.startsWith('192.168.137')?'Hotspot IP ✓':ip.startsWith('192.168')?'WiFi IP':ip.startsWith('10.')?'Network IP':'IP'}
              </span>
            </div>
          ))}
          {foundIPs.length>1&&(
            <Note type="w" T={Th}>⚠️ اختار الـ IP اللي تحت "Wireless LAN" مش "Ethernet" — لو بتستخدم Hotspot من اللابتوب ابحث عن 192.168.137.x</Note>
          )}
        </div>
      )}

      {/* No IPs found — manual entry */}
      {(showManual||foundIPs.length===0&&ipRaw.trim().length>10)&&foundIPs.length===0&&(
        <div style={{background:'#fef08a10',border:'1px solid #fef08a40',borderRadius:12,padding:14,marginBottom:14}}>
          <div style={{color:'#fef08a',fontWeight:700,marginBottom:8,direction:'rtl',fontFamily:'"Cairo",sans-serif'}}>⚠️ لم يتم العثور على IP — ادخله يدوياً:</div>
          <input value={manualIP} onChange={e=>setManualIP(e.target.value)} placeholder="192.168.x.x"
            style={{width:'100%',padding:'10px 12px',background:'#050b05',border:'1px solid #fef08a40',borderRadius:8,color:'#fef08a',fontSize:14,fontFamily:'monospace',outline:'none',boxSizing:'border-box'}}/>
          <div style={{color:Th.mt,fontSize:12,marginTop:6,direction:'rtl',fontFamily:'"Cairo",sans-serif'}}>
            ابحث عن "IPv4 Address" في نتيجة ipconfig واكتبه هنا
          </div>
        </div>
      )}

      {/* Confirmed IP display */}
      {(selectedIP||manualIP.trim())&&(
        <div style={{background:GF,border:'1px solid '+G+'40',borderRadius:8,padding:'12px 14px',marginBottom:12,display:'flex',alignItems:'center',justifyContent:'space-between'}}>
          <div>
            <div style={{color:Th.mt,fontSize:11,fontFamily:'"Cairo",sans-serif',marginBottom:2}}>الـ IP المختار:</div>
            <span style={{color:G,fontFamily:'monospace',fontSize:16,fontWeight:700}}>{selectedIP||manualIP.trim()}</span>
            <span style={{color:Th.mt,fontFamily:'monospace',fontSize:13}}>:5000</span>
          </div>
          <span style={{fontSize:20}}>✅</span>
        </div>
      )}

      <div style={{background:'#fef08a10',border:'1px solid #fef08a40',borderRadius:10,padding:12,marginBottom:14}}>
        <InfoRow icon="⚠️" text='ابحث عن IPv4 Address تحت "Wireless LAN adapter" — مش تحت Ethernet' warn T={Th}/>
        <InfoRow icon="⚠️" text="لو Hotspot من اللابتوب نفسه: ابحث عن Local Area Connection* وخد الـ IP 192.168.137.1" warn T={Th}/>
      </div>

      <NavRow onBack={onBack} onNext={confirmAndNext} disabled={!selectedIP&&!manualIP.trim()} nextLabel="تأكيد الـ IP ←" T={Th}/>
    </div>
  );
}

/* PHASE 6 — Run + Firewall */
function S_Run({state,onNext,onBack,T}){
  const Th=T||DARK;
  return(
    <div>
      <Title icon="▶️" title="شغّل الـ API — F5" sub='اختار profile "http" من السهم ↓ بجانب ▶ ثم F5' time="~2 دقيقة" T={Th}/>
      <div style={{marginTop:16}}>
        <Win title="SmartFarmAPI — Visual Studio 2022" w={420}>
          <div style={{background:'#2d2d2d',padding:'5px 7px',display:'flex',gap:6,alignItems:'center'}}>
            <div style={{background:'#2d7a2d',border:'3px solid #e81123',borderRadius:3,boxShadow:'0 0 0 3px #e8112330',padding:'4px 12px',color:'white',fontSize:11,fontWeight:700,display:'flex',alignItems:'center',gap:5}}>
              ▶
              <span style={{background:'#1a5a1a',padding:'2px 8px',borderRadius:3,fontSize:10}}>http ← اختار هذا</span>
            </div>
          </div>
          <div style={{background:'#1e1e1e',padding:10,fontFamily:'monospace',fontSize:10,lineHeight:1.8}}>
            <span style={{color:'#888'}}>Building SmartFarmAPI...<br/></span>
            <span style={{color:'#4ec9b0'}}>info: Now listening on: </span>
            <span style={{color:'#ce9178'}}>http://0.0.0.0:5000</span>
          </div>
        </Win>
        <RedArrow label='F5 — اختار http مش https'/>
      </div>
      <Note T={Th}>✅ لو شوفت "Now listening on: http://0.0.0.0:5000" — الـ API شغال!</Note>
      <Note type="w" T={Th}>⚠️ VS لازم يفضل شغّال — لو قفلته الـ API هيوقف والـ ESP مش هيتصل</Note>
      <NavRow onBack={onBack} onNext={onNext} nextLabel="شغال! ←" T={Th}/>
    </div>
  );
}

function S_Firewall({onNext,onBack,T}){
  const Th=T||DARK;
  const fwCmd='netsh advfirewall firewall add rule name="SmartFarm API" dir=in action=allow protocol=TCP localport=5000';
  return(
    <div>
      <Title icon="🔥" title="Firewall — افتح Port 5000" sub="خطوة ضرورية عشان الـ ESP يتصل من الشبكة" time="~2 دقيقة" T={Th}/>
      <div style={{background:Th.sf,border:'1px solid '+Th.bd,borderRadius:12,padding:16,marginBottom:14}}>
        <div style={{color:Th.tx,fontWeight:700,marginBottom:10,fontSize:13,direction:'rtl',fontFamily:'"Cairo",sans-serif'}}>شغّل الأمر ده في cmd كـ Administrator:</div>
        <div style={{background:'#000',padding:12,borderRadius:8,marginBottom:10,direction:'ltr',textAlign:'left'}}>
          <code style={{color:G,fontSize:11,wordBreak:'break-all',fontFamily:'monospace'}}>{fwCmd}</code>
        </div>
        <CopyBtn text={fwCmd} T={Th}/>
      </div>
      <div style={{background:'#fef08a10',border:'1px solid #fef08a40',borderRadius:12,padding:14,marginBottom:12}}>
        <div style={{color:'#fef08a',fontWeight:700,marginBottom:8,direction:'rtl',fontFamily:'"Cairo",sans-serif'}}>لو الـ ESP بيطلع connection refused:</div>
        <InfoRow icon="1️⃣" text="افتح Windows Defender Firewall → Turn off completely مؤقتاً" warn T={Th}/>
        <InfoRow icon="2️⃣" text="جرب الاتصال — لو نجح الـ Firewall هو السبب" warn T={Th}/>
        <InfoRow icon="3️⃣" text="بعدين أضف الـ rule بالأمر فوق وشغّل الـ Firewall تاني" warn T={Th}/>
      </div>
      <Note T={Th}>✅ بعد ما تشغّل الأمر — افتح المتصفح وتأكد: http://localhost:5000/api/sensorreadings/latest</Note>
      <NavRow onBack={onBack} onNext={onNext} nextLabel="تم ←" T={Th}/>
    </div>
  );
}

/* PHASE 7 — ESP Code (merged App1 generator + App2 timing) */
function S_ESP({state,upd,onNext,onBack,T}){
  const Th=T||DARK;
  const[minutes,setMinutes]=useState(state.espMinutes||1);

  const saveMinutes=(v)=>{setMinutes(v);upd('espMinutes',v);};
  const code=genESP(state.analysis,state.code,state.localIP,state.wifiSSID,state.wifiPass,minutes);

  return(
    <div>
      <Title icon="📡" title="الكود النهائي — ESP" sub="دخّل الـ WiFi والتوقيت والصق في Arduino IDE" time="~5 دقائق" T={Th}/>

      {/* IP confirmation */}
      <div style={{background:Th.sf,border:'2px solid '+G+'40',borderRadius:11,padding:12,marginBottom:13}}>
        <div style={{color:G,fontWeight:700,fontSize:12,marginBottom:6,direction:'rtl',fontFamily:'"Cairo",sans-serif'}}>📍 البيانات المحفوظة</div>
        {[['🌍 IP:Port',state.localIP||'لم يتم تحديده'],['البورد',(state.analysis&&state.analysis.boardName)||'ESP32']].map(([k,v])=>(
          <div key={k} style={{display:'flex',justifyContent:'space-between',fontSize:12,marginBottom:4}}>
            <span style={{color:Th.mt,fontFamily:'"Cairo",sans-serif'}}>{k}</span>
            <span style={{color:G,fontFamily:'monospace'}}>{v}</span>
          </div>
        ))}
      </div>

      {/* Pin diagram */}
      <div style={{background:Th.sf,border:'1px solid '+Th.bd,borderRadius:11,padding:13,marginBottom:13}}>
        <div style={{color:Th.tx,fontWeight:700,fontSize:13,marginBottom:10,direction:'rtl',fontFamily:'"Cairo",sans-serif'}}>📌 Pin Diagram سريع</div>
        <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:7}}>
          {[['DHT22','VCC→3.3V | DATA→D4 | GND→GND'],['Soil','VCC→3.3V | AO→A0/GPIO34 | GND→GND'],['BH1750','VCC→3.3V | SDA→D21 | SCL→D22'],['DS18B20','VCC→3.3V | DATA→D5+4.7kΩ | GND→GND']].map(([s,p])=>(
            <div key={s} style={{background:DARK.card,border:'1px solid '+DARK.bd,borderRadius:7,padding:'7px 9px'}}>
              <div style={{color:G,fontSize:11,fontWeight:700,marginBottom:2}}>{s}</div>
              <div style={{color:DARK.mt,fontSize:10,fontFamily:'monospace',lineHeight:1.5}}>{p}</div>
            </div>
          ))}
        </div>
      </div>

      {/* WiFi inputs */}
      <div style={{display:'flex',gap:10,marginBottom:13,flexWrap:'wrap'}}>
        <div style={{flex:1,minWidth:120}}>
          <label style={{color:Th.mt,fontSize:11,display:'block',marginBottom:4,direction:'rtl',fontFamily:'"Cairo",sans-serif'}}>📶 WiFi Name</label>
          <input value={state.wifiSSID} onChange={e=>upd('wifiSSID',e.target.value)} placeholder="MyWiFi"
            style={{width:'100%',padding:'9px 11px',background:'#050b05',border:'1px solid '+Th.bd,borderRadius:8,color:G,fontSize:12,fontFamily:'monospace',outline:'none',boxSizing:'border-box'}}/>
        </div>
        <div style={{flex:1,minWidth:120}}>
          <label style={{color:Th.mt,fontSize:11,display:'block',marginBottom:4,direction:'rtl',fontFamily:'"Cairo",sans-serif'}}>🔑 WiFi Password</label>
          <input value={state.wifiPass} onChange={e=>upd('wifiPass',e.target.value)} placeholder="password" type="password"
            style={{width:'100%',padding:'9px 11px',background:'#050b05',border:'1px solid '+Th.bd,borderRadius:8,color:Th.tx,fontSize:12,fontFamily:'monospace',outline:'none',boxSizing:'border-box'}}/>
        </div>
      </div>

      {/* Send timer (App2 feature) */}
      <div style={{background:Th.sf,border:'1px solid '+Th.bd,borderRadius:11,padding:13,marginBottom:13}}>
        <label style={{color:Th.tx,fontWeight:700,display:'block',marginBottom:8,direction:'rtl',fontFamily:'"Cairo",sans-serif'}}>⏱️ كل كام دقيقة تبعت البيانات للداتا بيز؟</label>
        <input type="number" min="1" max="60" value={minutes} onChange={e=>saveMinutes(Number(e.target.value))}
          style={{width:'100%',padding:'10px 12px',background:'#050b05',border:'1px solid '+G,borderRadius:8,color:G,fontSize:14,fontFamily:'monospace',outline:'none',boxSizing:'border-box'}}/>
        <div style={{color:Th.mt,fontSize:12,marginTop:6,direction:'rtl',fontFamily:'"Cairo",sans-serif'}}>
          = كل <strong style={{color:G}}>{minutes*60}</strong> ثانية = كل <strong style={{color:G}}>{minutes*60*1000}</strong> millisecond
        </div>
      </div>

      <CB code={code} fn="smart_farm_final.ino" T={Th}/>
      <Note T={Th}>✅ الكود ده كودك الأصلي + WiFi + Timer + API — انسخه والصقه في Arduino IDE وشغّله على طول</Note>
      <NavRow onBack={onBack} onNext={onNext} nextLabel="اختبر ←" T={Th}/>
    </div>
  );
}

/* PHASE 8 — Test (merged both apps' test screens) */
function S_Test({state,onNext,onBack,T}){
  const Th=T||DARK;
  const[res,setRes]=useState(null);
  const[busy,setBusy]=useState(false);
  const v0=((state.analysis&&state.analysis.variables)||[{name:'temperature_c'}])[0].name;
  const apiBase='http://'+(state.localIP||'localhost:5000');
  const sqlCheck='USE '+state.dbName+';\nSELECT TOP 10 * FROM SensorReadings ORDER BY ReadingTime DESC;';

  const test=async()=>{
    setBusy(true); setRes(null);
    try{
      const r=await fetch(apiBase+'/api/sensorreadings/latest',{signal:AbortSignal.timeout(5000)});
      const d=await r.json();
      setRes({ok:true,msg:'✅ الـ API شغال! رجع '+(Array.isArray(d)?d.length+' سجل':JSON.stringify(d).slice(0,60))});
    }catch(e){setRes({ok:false,msg:'✗ '+e.message+' — تأكد إن VS شغّال وضغطت F5'});}
    setBusy(false);
  };

  return(
    <div>
      <Title icon="🧪" title="اختبر إن كل حاجة شغالة" time="~3 دقائق" T={Th}/>

      {/* API live test */}
      <div style={{background:Th.sf,border:'2px solid '+G+'40',borderRadius:12,padding:16,marginBottom:14,textAlign:'center'}}>
        <div style={{color:Th.tx,fontSize:14,fontWeight:700,marginBottom:8,direction:'rtl',fontFamily:'"Cairo",sans-serif'}}>🚀 اختبر الـ API مباشرةً</div>
        <button onClick={test} disabled={busy} style={{background:'linear-gradient(135deg,'+G+','+GD+')',color:'#001a00',border:'none',borderRadius:50,padding:'12px 28px',fontSize:14,fontWeight:800,cursor:busy?'wait':'pointer',fontFamily:'monospace',marginBottom:10}}>
          {busy?'⏳ بيتصل...':'🔌 Test Connection'}
        </button>
        {res&&<div style={{background:res.ok?GF:'#fca5a510',border:'1px solid '+(res.ok?G:'#fca5a5'),borderRadius:8,padding:'10px 14px',fontSize:13,color:res.ok?G:'#fca5a5',fontFamily:'monospace'}}>{res.msg}</div>}
      </div>

      {/* Serial monitor expected output (from App2) */}
      <div style={{background:Th.sf,border:'1px solid '+Th.bd,borderRadius:12,padding:14,marginBottom:14}}>
        <div style={{color:G,fontWeight:700,fontSize:13,marginBottom:10,direction:'rtl',fontFamily:'"Cairo",sans-serif'}}>📟 Serial Monitor — المفروض تشوف:</div>
        <pre style={{background:'#000',color:'#4ade80',padding:12,borderRadius:8,fontFamily:'monospace',fontSize:11,direction:'ltr',textAlign:'left',margin:0,overflowX:'auto'}}>{`Connecting to WiFi....
✓ Connected! IP: 192.168.x.x
--- SYSTEM ONLINE ---
Temp: 25.5 | Hum: 60.0% | Soil: 45 | Water: 800
--- Sending to API ---
✓ SUCCESS 200 — Data saved!`}</pre>
        <div style={{color:Th.mt,fontSize:12,marginTop:8,direction:'rtl',fontFamily:'"Cairo",sans-serif'}}>
          <strong style={{color:G}}>200</strong> = البيانات اتحفظت في الداتا بيز ✅
        </div>
      </div>

      {/* Test steps */}
      <Steps items={[
        {t:'افتح المتصفح واكتب',d:'',code:apiBase+'/api/sensorreadings/latest'},
        {t:'POST تجريبي — افتح F12 → Console → الصق',d:'',code:'fetch("'+apiBase+'/api/sensorreadings",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({"'+v0+'":25.5})}).then(r=>r.json()).then(console.log)'},
        {t:'تحقق DB في SSMS',d:'',code:sqlCheck},
      ]} T={Th}/>

      {/* Common errors (from App2) */}
      <div style={{background:Th.sf,border:'1px solid '+Th.bd,borderRadius:12,padding:14,marginBottom:14}}>
        <div style={{color:'#fef08a',fontWeight:700,fontSize:13,marginBottom:10,direction:'rtl',fontFamily:'"Cairo",sans-serif'}}>⚠️ الأخطاء الشائعة وحلولها:</div>
        {[
          {e:'connection refused (-1)',s:'الـ IP غلط، أو الـ API مش شغّال، أو الـ Firewall — راجع خطوة الـ Firewall'},
          {e:'WiFi Failed',s:'اسم الشبكة أو كلمة السر غلط، أو الشبكة 5GHz بدل 2.4GHz'},
          {e:'HTTP 500',s:'خطأ في الداتا بيز — اسم الأعمدة مش متطابق مع الكود'},
          {e:'HTTP 404',s:'الـ API URL غلط — تأكد من /api/sensorreadings'},
          {e:'Connecting..........',s:'الـ ESP مش لاقي الشبكة — تأكد إن الـ Hotspot شغّال وعلى 2.4GHz'},
          {e:'البيانات مش بتتحفظ رغم 200',s:'اسم الـ columns في SQL مختلف عن JSON — تأكد من التطابق'},
        ].map((r,i)=>(
          <div key={i} style={{borderBottom:'1px solid '+Th.bd,paddingBottom:8,marginBottom:8}}>
            <div style={{color:'#f87171',fontFamily:'monospace',fontSize:11,marginBottom:3}}>✗ {r.e}</div>
            <div style={{color:Th.tx,fontSize:12,direction:'rtl',fontFamily:'"Cairo",sans-serif'}}>→ {r.s}</div>
          </div>
        ))}
      </div>

      <NavRow onBack={onBack} onNext={onNext} nextLabel="🎉 كل حاجة شغالة!" T={Th}/>
    </div>
  );
}

function S_Done({state,reset,T}){
  const Th=T||DARK;
  const[name,setName]=useState('');
  const[cert,setCert]=useState(false);
  const vars=(state.analysis&&state.analysis.variables)||[];
  return(
    <div style={{textAlign:'center',padding:'36px 16px'}}>
      <div style={{fontSize:64,marginBottom:10}}>🎉</div>
      <h2 style={{color:G,fontFamily:'monospace',fontSize:22,margin:'0 0 6px'}}>مبروك! النظام شغال!</h2>
      <p style={{color:Th.tx,marginBottom:24,direction:'rtl',fontFamily:'"Cairo",sans-serif'}}>ESP → WiFi → Hotspot → API → SQL Server ✅</p>
      <div style={{background:Th.sf,border:'1px solid '+G+'30',borderRadius:12,padding:16,maxWidth:420,margin:'0 auto 20px',textAlign:'right',direction:'rtl'}}>
        {[
          ['البورد',(state.analysis&&state.analysis.boardName)||'—'],
          ['المتغيرات',vars.map(v=>v.name).join(', ')||'—'],
          ['DB',state.dbName],
          ['الـ IP',state.localIP||'—'],
          ['API',apiUrl(state)],
          ['التوقيت','كل '+(state.espMinutes||1)+' دقيقة'],
        ].map(([k,v])=>(
          <div key={k} style={{marginBottom:6,borderBottom:'1px solid '+Th.bd,paddingBottom:6,display:'flex',justifyContent:'space-between'}}>
            <span style={{color:Th.tx,fontFamily:'monospace',fontSize:11}}>{v}</span>
            <span style={{color:Th.mt,fontSize:11,fontFamily:'"Cairo",sans-serif'}}>{k}</span>
          </div>
        ))}
      </div>
      <div style={{background:Th.sf,border:'2px solid '+G+'40',borderRadius:12,padding:16,maxWidth:420,margin:'0 auto 20px'}}>
        <div style={{color:Th.tx,fontSize:13,fontWeight:700,marginBottom:8,direction:'rtl',fontFamily:'"Cairo",sans-serif'}}>🏆 احصل على شهادتك</div>
        <input value={name} onChange={e=>setName(e.target.value)} placeholder="اكتب اسمك بالعربي"
          style={{width:'100%',padding:'10px 13px',background:'#050b05',border:'2px solid '+G+'40',borderRadius:9,color:G,fontSize:14,fontFamily:'"Cairo",sans-serif',outline:'none',boxSizing:'border-box',textAlign:'right',direction:'rtl',marginBottom:10}}/>
        <button onClick={()=>setCert(true)} disabled={!name.trim()}
          style={{width:'100%',background:name.trim()?'linear-gradient(135deg,'+G+','+GD+')':'#1a3020',color:name.trim()?'#001a00':Th.mt,border:'none',borderRadius:9,padding:'11px',fontSize:14,fontWeight:800,cursor:name.trim()?'pointer':'not-allowed',fontFamily:'monospace'}}>
          🏆 احصل على الشهادة
        </button>
      </div>
      <Btn label="🔄 مشروع جديد" onClick={reset} type="o" T={Th}/>
      {cert&&<Cert name={name} db={state.dbName} board={(state.analysis&&state.analysis.boardName)||'ESP32'} api={apiUrl(state)} onClose={()=>setCert(false)}/>}
    </div>
  );
}

function apiUrl(state){
  return 'http://'+(state.localIP||'localhost:5000')+'/api/sensorreadings';
}

/* ── SCREENS REGISTRY (merged, logically ordered) ────────── */
const SCREENS=[
  {ph:-1,C:S_Hero},
  // Phase 0: Code analysis
  {ph:0, C:S_BigPicture},
  {ph:0, C:S_Code},
  {ph:0, C:S_Analysis},
  // Phase 1: SSMS install
  {ph:1, C:S_SSMS_Vid},
  {ph:1, C:S_SSMS1},
  {ph:1, C:S_SSMS2},
  {ph:1, C:S_SSMS3},
  {ph:1, C:S_SSMS4},
  {ph:1, C:S_SA},
  // Phase 2: DB creation
  {ph:2, C:S_DB1},
  {ph:2, C:S_DB2},
  {ph:2, C:S_API_Vid},
  // Phase 3: VS + project setup
  {ph:3, C:S_VS1},
  {ph:3, C:S_VS2},
  {ph:3, C:S_VS3},
  {ph:3, C:S_VS4},
  {ph:3, C:S_VS5},
  {ph:3, C:S_VS6},
  // Phase 4: API code files
  {ph:4, C:S_LaunchSettings},
  {ph:4, C:S_API0},
  {ph:4, C:S_API1},
  {ph:4, C:S_API2},
  {ph:4, C:S_API3},
  // Phase 5: Network setup (App2 screens)
  {ph:5, C:S_Net1},
  {ph:5, C:S_Net2},
  {ph:5, C:S_Net3},
  {ph:5, C:S_Net4},
  // Phase 6: Run + Firewall
  {ph:6, C:S_Run},
  {ph:6, C:S_Firewall},
  // Phase 7: ESP code gen
  {ph:7, C:S_ESP},
  // Phase 8: Test + verify + done
  {ph:8, C:S_Test},
  {ph:8, C:S_Done},
];
const TOTAL=SCREENS.length;
const INIT={code:'',analysis:null,localIP:'192.168.1.100:5000',ipRaw:'',dbPass:'',wifiSSID:'',wifiPass:'',dbName:'SmartFarmDB',espMinutes:1,projName:'SmartFarmAPI'};
const LSK='sf_v3';

/* ── MAIN APP ───────────────────────────────────────────── */
export default function App(){
  const[idx,setIdx]=useState(()=>{try{return parseInt(localStorage.getItem(LSK+'_i')||'0',10);}catch{return 0;}});
  const[st,setSt] =useState(()=>{try{return{...INIT,...JSON.parse(localStorage.getItem(LSK+'_s')||'{}')};}catch{return INIT;}});
  const[dark,setDark]=useState(()=>{try{return localStorage.getItem(LSK+'_d')!=='false';}catch{return true;}});
  const[showTS,setShowTS]=useState(false);
  const[showConfirm,setShowConfirm]=useState(false);
  const T=dark?DARK:LIGHT;

  const upd=useCallback((k,v)=>setSt(p=>{const n={...p,[k]:v};try{localStorage.setItem(LSK+'_s',JSON.stringify(n));}catch(_){}return n;}),[]);
  const goTo=useCallback(i=>{setIdx(i);try{localStorage.setItem(LSK+'_i',String(i));}catch(_){}}, []);
  const next=useCallback(()=>goTo(Math.min(idx+1,TOTAL-1)),[idx,goTo]);
  const back=useCallback(()=>goTo(Math.max(idx-1,0)),[idx,goTo]);
  const reset=useCallback(()=>setShowConfirm(true),[]);
  const doReset=()=>{try{localStorage.removeItem(LSK+'_s');localStorage.removeItem(LSK+'_i');}catch(_){}setSt({...INIT});setIdx(0);setShowConfirm(false);};

  const{ph,C:Comp}=SCREENS[idx];
  const isHero=ph===-1;
  const phs=SCREENS.filter(s=>s.ph===ph);
  const pIdx=idx-SCREENS.findIndex(s=>s.ph===ph);

  return(
    <div style={{minHeight:'100vh',background:T.bg,color:T.tx,fontFamily:'"Segoe UI",sans-serif',transition:'background .3s'}}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Cairo:wght@400;700;900&display=swap');
        *{box-sizing:border-box}
        ::-webkit-scrollbar{width:5px}
        ::-webkit-scrollbar-track{background:${T.bg}}
        ::-webkit-scrollbar-thumb{background:${T.bd};border-radius:3px}
        @media print{.np{display:none!important}}
      `}</style>

      {/* Top nav */}
      <div className="np" style={{background:dark?'#05090580':'#f0fdf4cc',backdropFilter:'blur(16px)',borderBottom:'1px solid '+T.bd,padding:'0 18px',position:'sticky',top:0,zIndex:100}}>
        <div style={{maxWidth:760,margin:'0 auto',display:'flex',alignItems:'center',justifyContent:'space-between',height:50}}>
          <button onClick={()=>goTo(0)} style={{background:'none',border:'none',cursor:'pointer',display:'flex',alignItems:'center',gap:8}}>
            <span style={{fontSize:16}}>🌿</span>
            <span style={{fontWeight:900,fontSize:16,color:G,fontFamily:'"Cairo",sans-serif',direction:'rtl'}}>صلِّي على النبي</span>
          </button>
          <div style={{display:'flex',alignItems:'center',gap:8}}>
            {!isHero&&<div style={{background:T.sf,border:'1px solid '+T.bd,borderRadius:20,padding:'3px 10px',fontSize:11,color:T.mt,fontFamily:'monospace'}}>{idx}/{TOTAL-1}</div>}
            {!isHero&&<button onClick={reset} style={{background:'transparent',border:'1px solid '+T.bd,borderRadius:8,padding:'5px 10px',cursor:'pointer',fontSize:11,color:T.mt,fontFamily:'"Cairo",sans-serif',whiteSpace:'nowrap'}}>🔄 مشروع جديد</button>}
            <button onClick={()=>setShowTS(true)} style={{background:T.sf,border:'1px solid '+T.bd,borderRadius:8,padding:'5px 10px',cursor:'pointer',fontSize:11,color:T.mt,fontFamily:'"Cairo",sans-serif'}}>🛠️ مشكلة؟</button>
            <button onClick={()=>{const v=!dark;setDark(v);try{localStorage.setItem(LSK+'_d',String(v));}catch(_){}}} style={{background:T.sf,border:'1px solid '+T.bd,borderRadius:8,padding:'5px 10px',cursor:'pointer',fontSize:16}}>{dark?'☀️':'🌙'}</button>
          </div>
        </div>
        {!isHero&&<div style={{height:3,background:T.bd}}><div style={{height:'100%',background:G,width:((idx/(TOTAL-1))*100)+'%',transition:'width .4s ease'}}/></div>}
      </div>

      {!isHero&&<PhaseBar cur={ph} T={T}/>}

      <div style={{maxWidth:700,margin:'0 auto',padding:isHero?'0 18px':'22px 18px 90px'}}>
        {!isHero&&phs.length>1&&(
          <div style={{display:'flex',gap:4,marginBottom:16}}>
            {phs.map((_,i)=><div key={i} style={{height:3,flex:1,borderRadius:2,background:i<=pIdx?G:T.bd,transition:'background .3s'}}/>)}
          </div>
        )}
        <Comp state={st} upd={upd} onNext={next} onBack={back} goTo={goTo} reset={reset} T={T}/>
      </div>

      <div className="np" style={{position:'fixed',bottom:0,left:0,right:0,background:dark?'#030706':T.sf,borderTop:'1px solid '+T.bd,padding:'7px 18px',textAlign:'center',fontSize:10,color:T.mt,fontFamily:'monospace'}}>{BRAND}</div>

      {showTS&&<Troubleshoot onClose={()=>setShowTS(false)} T={T}/>}
      {showConfirm&&<ConfirmDlg onYes={doReset} onNo={()=>setShowConfirm(false)} T={T}/>}
    </div>
  );
}
