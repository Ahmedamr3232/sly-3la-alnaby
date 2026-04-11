import React, { useState } from "react";

const G='#4ade80', GD='#16a34a', GF='#4ade8012';
const DARK={bg:'#07100a',sf:'#0d170d',bd:'#1a3320',tx:'#dcfce7',mt:'#4a7a55',card:'#0a1a0a'};
const BRAND='🌿 Made by Sly 3la Alnaby · STEM الفيوم · S27';

const btn  = {background:`linear-gradient(135deg,${G},${GD})`,color:'#000',border:'none',padding:'12px 25px',borderRadius:'8px',cursor:'pointer',fontWeight:'bold',width:'100%',marginTop:'10px',fontSize:15};
const btnO = {background:'transparent',color:G,border:`1px solid ${G}`,padding:'12px 25px',borderRadius:'8px',cursor:'pointer',width:'100%',marginTop:'10px',fontSize:15};
const inp  = {width:'100%',padding:'12px',borderRadius:'8px',border:`1px solid ${DARK.bd}`,background:DARK.sf,color:'#fff',marginTop:'8px',boxSizing:'border-box',fontSize:14};
const code = {background:'#000',color:'#4ade80',padding:'20px',borderRadius:'8px',overflowX:'auto',fontSize:'12px',direction:'ltr',textAlign:'left',border:`1px solid ${DARK.bd}`,whiteSpace:'pre',fontFamily:'monospace',position:'relative'};

function extractIPv4(text){
  const matches=text.match(/(?:IPv4[^:]*:\s*|^|\s)((?:10|172(?:\.(?:1[6-9]|2\d|3[01]))|192\.168)\.\d+\.\d+)/gim);
  if(!matches) return null;
  const ips=matches.map(m=>m.replace(/IPv4[^:]*:\s*/i,'').trim()).filter(ip=>!ip.endsWith('.1.1'));
  return ips[0]||null;
}

function copyText(text){
  if(navigator.clipboard&&navigator.clipboard.writeText) return navigator.clipboard.writeText(text).catch(()=>fb(text));
  return fb(text);
}
function fb(text){
  const ta=document.createElement('textarea');
  ta.value=text; ta.style.cssText='position:fixed;top:0;left:0;width:2em;height:2em;opacity:0';
  document.body.appendChild(ta); ta.focus(); ta.select(); ta.setSelectionRange(0,99999);
  document.execCommand('copy'); document.body.removeChild(ta);
  return Promise.resolve();
}

function Card({children,warn}){
  return <div style={{background:warn?'#fef08a10':DARK.sf,border:`1px solid ${warn?'#fef08a40':DARK.bd}`,borderRadius:12,padding:20,marginBottom:16}}>{children}</div>;
}
function InfoRow({icon,text,warn}){
  return(
    <div style={{display:'flex',gap:10,marginBottom:10,alignItems:'flex-start'}}>
      <span style={{flexShrink:0}}>{icon}</span>
      <span style={{color:warn?'#fef08a':DARK.tx,lineHeight:1.7}}>{text}</span>
    </div>
  );
}
function CopyBtn({text}){
  const[ok,setOk]=useState(false);
  return(
    <button onClick={()=>copyText(text).then(()=>{setOk(true);setTimeout(()=>setOk(false),2000)})}
      style={{background:ok?GF:'#1a3020',color:ok?G:DARK.mt,border:`1px solid ${ok?G:DARK.bd}`,borderRadius:6,padding:'4px 12px',cursor:'pointer',fontSize:12,fontFamily:'monospace'}}>
      {ok?'✓ Copied':'📋 Copy'}
    </button>
  );
}

const STEPS=['الشبكة','VPN','Hotspot','الـ IP','Program.cs','Firewall','التوقيت','الكود','تحقق'];

export default function App(){
  const[step,setStep]=useState(0);
  const[ip,setIp]=useState('');
  const[ipRaw,setIpRaw]=useState('');
  const[ipExtracted,setIpExtracted]=useState('');
  const[minutes,setMinutes]=useState(1);
  const[ssid,setSsid]=useState('');
  const[pass,setPass]=useState('');
  const[copied,setCopied]=useState(false);

  const next=()=>setStep(s=>s+1);
  const back=()=>setStep(s=>s-1);

  const extractAndNext=()=>{
    const found=extractIPv4(ipRaw);
    if(found){setIp(found);setIpExtracted(found);next();}
    else{
      // try direct IP entry
      const direct=ipRaw.trim();
      if(/^\d+\.\d+\.\d+\.\d+$/.test(direct)){setIp(direct);setIpExtracted(direct);next();}
      else alert('لم يتم العثور على IPv4 — تأكد من لصق النص كامل أو اكتب الـ IP مباشرة');
    }
  };

  const timerMs = minutes * 60 * 1000;

  const programCs=`var builder = WebApplication.CreateBuilder(args);

// Add services
builder.Services.AddControllers();

// Enable CORS — allows ESP to connect
builder.Services.AddCors(options =>
{
    options.AddPolicy("AllowAll", policy =>
    {
        policy.AllowAnyOrigin()
              .AllowAnyMethod()
              .AllowAnyHeader();
    });
});

// Listen on ALL network interfaces — required for ESP32
builder.WebHost.UseUrls("http://0.0.0.0:5000");

var app = builder.Build();

// IMPORTANT: order matters
app.UseCors("AllowAll");
app.UseRouting();
app.UseAuthorization();
app.MapControllers();
app.Run();`;

  const espCode=`#include "DHT.h"
#include <WiFi.h>
#include <HTTPClient.h>

// --- Configuration ---
const char* SSID    = "${ssid}";
const char* PASS    = "${pass}";
const char* API_URL = "http://${ip}:5000/api/sensorreadings";

// Pins
#define DHTPIN 22
#define DHTTYPE DHT22
int soilmoisturepin = 32;
int waterlevelpin   = 12;
int fanpin          = 2;
int humidifierpin   = 4;
int pumppin         = 5;

// Thresholds
int maxheat         = 20;
int minhumidity     = 50;
int minwaterlevel   = 500;
int minsoilmoisture = 50;
int minsoilcal      = 1047;
int maxsoilcal      = 3504;

unsigned long lastTimeSent = 0;
const unsigned long timerDelay = ${timerMs}; // ${minutes} دقيقة = ${timerMs/1000} ثانية

DHT dht(DHTPIN, DHTTYPE);

// --- WiFi Connect ---
void connectWiFi() {
  if (WiFi.status() == WL_CONNECTED) return;
  Serial.print("Connecting to WiFi");
  WiFi.begin(SSID, PASS);
  int attempts = 0;
  while (WiFi.status() != WL_CONNECTED && attempts < 20) {
    delay(500); Serial.print("."); attempts++;
  }
  if (WiFi.status() == WL_CONNECTED)
    Serial.println("\\n✓ Connected! IP: " + WiFi.localIP().toString());
  else
    Serial.println("\\n✗ WiFi Failed. Check SSID/PASS.");
}

// --- Send Data to API ---
void sendData(float h, float t, float soil, float water) {
  if (WiFi.status() != WL_CONNECTED) { connectWiFi(); return; }
  HTTPClient http;
  http.begin(API_URL);
  http.addHeader("Content-Type", "application/json");
  String payload = "{\\"humidity\\":" + String(h) +
                   ",\\"temperature\\":" + String(t) +
                   ",\\"soilmoisture\\":" + String(soil) +
                   ",\\"waterlevel\\":" + String(water) + "}";
  Serial.println("\\n--- Sending to API ---");
  int code = http.POST(payload);
  if (code == 200)
    Serial.println("✓ SUCCESS 200 — Data saved to database!");
  else if (code == -1)
    Serial.println("✗ Connection Refused — Check IP, Firewall, VPN");
  else
    Serial.printf("✗ Error code: %d\\n", code);
  http.end();
}

void setup() {
  Serial.begin(115200);
  dht.begin();
  pinMode(fanpin, OUTPUT);
  pinMode(humidifierpin, OUTPUT);
  pinMode(pumppin, OUTPUT);
  pinMode(soilmoisturepin, INPUT);
  pinMode(waterlevelpin, INPUT);
  connectWiFi();
  Serial.println("--- SYSTEM ONLINE ---");
}

void loop() {
  float temp  = dht.readTemperature();
  float hum   = dht.readHumidity();
  int rawsoil = analogRead(soilmoisturepin);
  float water = analogRead(waterlevelpin);
  float soil  = map(rawsoil, minsoilcal, maxsoilcal, 0, 100);

  Serial.printf("Temp: %.1f | Hum: %.1f%% | Soil: %.0f | Water: %.0f\\n",
                temp, hum, soil, water);

  // Actuator Control
  digitalWrite(fanpin,       (temp  > maxheat)         ? HIGH : LOW);
  digitalWrite(humidifierpin,(hum   < minhumidity)      ? HIGH : LOW);
  digitalWrite(pumppin,      (soil  < minsoilmoisture)  ? HIGH : LOW);

  // Send every ${minutes} minute(s)
  if (millis() - lastTimeSent > timerDelay) {
    sendData(hum, temp, soil, water);
    lastTimeSent = millis();
  }
  delay(2000);
}`;

  const sqlCheck=`USE YourDatabaseName;
SELECT TOP 10 * FROM SensorReadings
ORDER BY ReadingTime DESC;`;

  return(
    <div style={{backgroundColor:DARK.bg,color:DARK.tx,minHeight:'100vh',fontFamily:'"Cairo",Tahoma,sans-serif',padding:'20px',direction:'rtl'}}>
      <style>{`@import url('https://fonts.googleapis.com/css2?family=Cairo:wght@400;700;900&display=swap');*{box-sizing:border-box}`}</style>
      <div style={{maxWidth:'640px',margin:'0 auto'}}>

        {/* Header */}
        <div style={{textAlign:'center',marginBottom:28}}>
          <div style={{fontSize:38,marginBottom:6}}>🌿</div>
          <h1 style={{color:G,fontSize:24,margin:0}}>SmartFarm ESP Connector</h1>
          <p style={{color:DARK.mt,margin:'5px 0 0',fontSize:13}}>ربط الـ ESP32 بالـ API خطوة بخطوة</p>
        </div>

        {/* Progress */}
        <div style={{display:'flex',gap:4,marginBottom:24}}>
          {STEPS.map((s,i)=>(
            <div key={i} style={{flex:1,textAlign:'center'}}>
              <div style={{height:3,borderRadius:2,background:i<=step?G:DARK.bd,marginBottom:3,transition:'background .3s'}}/>
              <span style={{fontSize:9,color:i===step?G:DARK.mt,whiteSpace:'nowrap'}}>{s}</span>
            </div>
          ))}
        </div>

        {/* ── STEP 0: Network Setup ── */}
        {step===0&&(
          <div>
            <h2 style={{color:G}}>📡 إعداد الشبكة</h2>
            <Card>
              <p style={{fontWeight:700,color:G,marginBottom:12}}>المطلوب: الـ ESP والـ API على نفس الشبكة</p>
              <InfoRow icon="📱" text="شغّل Hotspot من موبايل أو لابتوب ثاني — مش من نفس اللابتوب اللي عليه الـ API"/>
              <InfoRow icon="💻" text="وصّل اللابتوب اللي عليه الـ API على نفس الـ Hotspot ده"/>
              <InfoRow icon="📡" text="الـ ESP32 هيتوصل بنفس الـ Hotspot في الكود"/>
              <InfoRow icon="📶" text="تأكد إن الـ Hotspot على نطاق 2.4GHz مش 5GHz — الـ ESP32 مش بيدعم 5GHz" warn/>
            </Card>
            <Card warn>
              <InfoRow icon="⚠️" text="الـ ESP32 لا يدعم شبكات 5GHz — لو الـ Hotspot على 5GHz مش هيتصل خالص" warn/>
              <InfoRow icon="📱" text="على الموبايل: Settings → Hotspot → Band → اختار 2.4GHz" warn/>
              <InfoRow icon="💻" text="على الـ Windows: Settings → Mobile Hotspot → Edit → Network Band → 2.4GHz" warn/>
            </Card>
            <button onClick={next} style={btn}>فهمت، التالي ←</button>
          </div>
        )}

        {/* ── STEP 1: VPN ── */}
        {step===1&&(
          <div>
            <h2 style={{color:G}}>🔒 أغلق الـ VPN</h2>
            <Card warn>
              <p style={{color:'#fef08a',fontWeight:700,marginBottom:12}}>⚠️ الـ VPN يسبب connection refused حتى لو كل حاجة تانية صح</p>
              <InfoRow icon="🔴" text="أغلق الـ VPN على اللابتوب اللي عليه الـ API" warn/>
              <InfoRow icon="🔴" text="أغلق الـ VPN على الجهاز اللي بيعمل الـ Hotspot" warn/>
              <InfoRow icon="✅" text="تأكد إن مفيش VPN شغال على أي جهاز في الشبكة"/>
            </Card>
            <div style={{display:'flex',gap:10}}>
              <button onClick={back} style={btnO}>السابق</button>
              <button onClick={next} style={btn}>أغلقت الـ VPN ←</button>
            </div>
          </div>
        )}

        {/* ── STEP 2: Open Hotspot then get IP ── */}
        {step===2&&(
          <div>
            <h2 style={{color:G}}>📱 شغّل الـ Hotspot الآن</h2>
            <Card>
              <InfoRow icon="1️⃣" text="شغّل الـ Hotspot من الموبايل أو اللابتوب الثاني"/>
              <InfoRow icon="2️⃣" text="وصّل اللابتوب اللي عليه الـ API على الـ Hotspot"/>
              <InfoRow icon="3️⃣" text="انتظر لحد ما يتصل"/>
            </Card>
            <Card warn>
              <InfoRow icon="⚠️" text="مهم: الـ IP بيتغير كل ما تفتح شبكة جديدة — لازم تاخد الـ IP بعد ما تتصل على الـ Hotspot مش قبله" warn/>
            </Card>
            <div style={{display:'flex',gap:10}}>
              <button onClick={back} style={btnO}>السابق</button>
              <button onClick={next} style={btn}>اتصلت على الـ Hotspot ←</button>
            </div>
          </div>
        )}

        {/* ── STEP 3: IP Address ── */}
        {step===3&&(
          <div>
            <h2 style={{color:G}}>🔍 استخراج الـ IP</h2>
            <Card>
              <p style={{fontWeight:700,marginBottom:10}}>افتح cmd على اللابتوب اللي عليه الـ API واكتب:</p>
              <div style={{background:'#000',padding:12,borderRadius:8,fontFamily:'monospace',marginBottom:12,display:'flex',justifyContent:'space-between',alignItems:'center'}}>
                <code style={{color:G,fontSize:18}}>ipconfig</code>
                <CopyBtn text="ipconfig"/>
              </div>
              <p style={{color:DARK.mt,fontSize:13}}>انسخ كل النص اللي بيطلع أو اكتب الـ IPv4 Address مباشرة</p>
            </Card>
            <div style={{marginBottom:16}}>
              <label style={{fontWeight:700}}>الصق هنا كل نتيجة ipconfig أو الـ IP مباشرة:</label>
              <textarea value={ipRaw} onChange={e=>setIpRaw(e.target.value)}
                placeholder={"الصق نتيجة ipconfig هنا...\nأو اكتب الـ IP مباشرة مثال: 192.168.137.1"}
                style={{...inp,height:120,resize:'vertical',fontFamily:'monospace',fontSize:12}}/>
            </div>
            {ipExtracted&&(
              <div style={{background:GF,border:`1px solid ${G}40`,borderRadius:8,padding:'10px 14px',marginBottom:12,fontFamily:'monospace',color:G,fontSize:14}}>
                ✓ تم استخراج الـ IP: <strong>{ipExtracted}</strong>
              </div>
            )}
            <Card warn>
              <InfoRow icon="⚠️" text='ابحث عن IPv4 Address تحت "Wireless LAN adapter" — مش تحت Ethernet' warn/>
              <InfoRow icon="⚠️" text="لو بتستخدم Hotspot من اللابتوب نفسه: ابحث عن Local Area Connection* وخد الـ IP بتاعه" warn/>
            </Card>
            <div style={{display:'flex',gap:10}}>
              <button onClick={back} style={btnO}>السابق</button>
              <button onClick={extractAndNext} disabled={!ipRaw.trim()} style={{...btn,opacity:!ipRaw.trim()?0.4:1}}>استخرج الـ IP ←</button>
            </div>
          </div>
        )}

        {/* ── STEP 4: Program.cs ── */}
        {step===4&&(
          <div>
            <h2 style={{color:G}}>⚙️ Program.cs</h2>
            <p style={{color:DARK.mt,fontSize:13,marginBottom:12}}>استبدل محتوى Program.cs بالكود ده — بيسمح للـ ESP يتصل من أي IP</p>
            <div style={{position:'relative',marginBottom:16}}>
              <pre style={code}>{programCs}</pre>
              <div style={{position:'absolute',top:10,left:10}}>
                <CopyBtn text={programCs}/>
              </div>
            </div>
            <Card>
              <InfoRow icon="🔑" text='السطر المهم: UseUrls("http://0.0.0.0:5000") — بيقول للـ API يسمع من أي جهاز مش بس localhost'/>
              <InfoRow icon="✅" text="بعد ما تحط الكود اضغط F5 في VS عشان تشغّل الـ API"/>
            </Card>
            <div style={{display:'flex',gap:10}}>
              <button onClick={back} style={btnO}>السابق</button>
              <button onClick={next} style={btn}>حطيت الكود وشغّلت الـ API ←</button>
            </div>
          </div>
        )}

        {/* ── STEP 5: Firewall ── */}
        {step===5&&(
          <div>
            <h2 style={{color:G}}>🔥 Firewall</h2>
            <Card>
              <p style={{fontWeight:700,marginBottom:10}}>شغّل الأمر ده في cmd كـ Administrator:</p>
              <div style={{background:'#000',padding:12,borderRadius:8,fontFamily:'monospace',marginBottom:12,direction:'ltr',textAlign:'left'}}>
                <code style={{color:G,fontSize:11,wordBreak:'break-all'}}>
                  {'netsh advfirewall firewall add rule name="SmartFarm API" dir=in action=allow protocol=TCP localport=5000'}
                </code>
              </div>
              <CopyBtn text='netsh advfirewall firewall add rule name="SmartFarm API" dir=in action=allow protocol=TCP localport=5000'/>
            </Card>
            <Card warn>
              <p style={{color:'#fef08a',fontWeight:700,marginBottom:8}}>لو الـ ESP بيطلع connection refused:</p>
              <InfoRow icon="1️⃣" text="افتح Windows Defender Firewall → Turn off completely مؤقتاً" warn/>
              <InfoRow icon="2️⃣" text="جرب الاتصال — لو نجح الـ Firewall هو السبب" warn/>
              <InfoRow icon="3️⃣" text="بعدين أضف الـ rule بالأمر فوق وشغّل الـ Firewall تاني" warn/>
            </Card>
            <div style={{display:'flex',gap:10}}>
              <button onClick={back} style={btnO}>السابق</button>
              <button onClick={next} style={btn}>التالي ←</button>
            </div>
          </div>
        )}

        {/* ── STEP 6: Minutes + WiFi ── */}
        {step===6&&(
          <div>
            <h2 style={{color:G}}>⏱️ إعدادات الإرسال</h2>
            <Card>
              <label style={{fontWeight:700,display:'block',marginBottom:8}}>كل كام دقيقة تبعت البيانات للداتا بيز؟</label>
              <input type="number" min="1" max="60" value={minutes}
                onChange={e=>setMinutes(Number(e.target.value))} style={inp}/>
              <p style={{color:DARK.mt,fontSize:12,marginTop:6}}>
                = كل <strong style={{color:G}}>{minutes*60}</strong> ثانية = كل <strong style={{color:G}}>{minutes*60*1000}</strong> millisecond
              </p>
            </Card>
            <Card>
              <label style={{fontWeight:700,display:'block',marginBottom:8}}>اسم الـ Hotspot (SSID):</label>
              <input type="text" value={ssid} onChange={e=>setSsid(e.target.value)} style={inp} placeholder="اسم الشبكة"/>
              <label style={{fontWeight:700,display:'block',marginTop:12,marginBottom:8}}>كلمة سر الـ Hotspot:</label>
              <input type="password" value={pass} onChange={e=>setPass(e.target.value)} style={inp} placeholder="كلمة السر"/>
            </Card>
            <div style={{display:'flex',gap:10}}>
              <button onClick={back} style={btnO}>السابق</button>
              <button onClick={next} disabled={!ssid||!pass} style={{...btn,opacity:(!ssid||!pass)?0.4:1}}>
                توليد الكود ←
              </button>
            </div>
          </div>
        )}

        {/* ── STEP 7: Generated Code ── */}
        {step===7&&(
          <div>
            <h2 style={{color:G}}>✅ كود الـ ESP32 الجاهز</h2>
            <Card>
              {[['الشبكة',ssid],['الـ IP',ip+':5000'],['التوقيت','كل '+minutes+' دقيقة']].map(([k,v])=>(
                <div key={k} style={{display:'flex',justifyContent:'space-between',marginBottom:6}}>
                  <span style={{color:DARK.mt}}>{k}:</span>
                  <span style={{color:G,fontFamily:'monospace'}}>{v}</span>
                </div>
              ))}
            </Card>
            <div style={{position:'relative',marginBottom:16}}>
              <pre style={code}>{espCode}</pre>
              <div style={{position:'absolute',top:10,left:10}}>
                <CopyBtn text={espCode}/>
              </div>
            </div>
            <Card warn>
              <p style={{color:'#fef08a',fontWeight:700,marginBottom:8}}>⚠️ قبل ما ترفع الكود:</p>
              <InfoRow icon="✓" text="VS شغّال والـ API running (F5)"/>
              <InfoRow icon="✓" text="أغلق VPN على الجهازين"/>
              <InfoRow icon="✓" text="الـ ESP والـ PC على نفس الـ Hotspot"/>
              <InfoRow icon="✓" text="افتح Serial Monitor على 115200"/>
            </Card>
            <div style={{display:'flex',gap:10}}>
              <button onClick={back} style={btnO}>السابق</button>
              <button onClick={next} style={btn}>رفعت الكود ←</button>
            </div>
          </div>
        )}

        {/* ── STEP 8: Verify ── */}
        {step===8&&(
          <div>
            <h2 style={{color:G}}>🔍 تحقق من وصول البيانات</h2>
            
            <Card>
              <p style={{fontWeight:700,color:G,marginBottom:12}}>Serial Monitor — المفروض تشوف:</p>
              <pre style={{background:'#000',color:'#4ade80',padding:14,borderRadius:8,fontFamily:'monospace',fontSize:12,direction:'ltr',textAlign:'left',margin:0}}>
{`Connecting to WiFi....
✓ Connected! IP: 192.168.x.x
--- SYSTEM ONLINE ---
Temp: 25.5 | Hum: 60.0% | Soil: 45 | Water: 800
--- Sending to API ---
✓ SUCCESS 200 — Data saved to database!`}
              </pre>
              <p style={{color:DARK.mt,fontSize:13,marginTop:10}}>
                <strong style={{color:G}}>200</strong> = البيانات اتحفظت في الداتا بيز ✅
              </p>
            </Card>

            <Card>
              <p style={{fontWeight:700,color:G,marginBottom:12}}>تحقق في SSMS — شغّل الـ Query ده:</p>
              <div style={{position:'relative'}}>
                <pre style={{background:'#000',color:'#4ade80',padding:14,borderRadius:8,fontFamily:'monospace',fontSize:12,direction:'ltr',textAlign:'left',margin:0}}>{sqlCheck}</pre>
                <div style={{marginTop:8}}><CopyBtn text={sqlCheck}/></div>
              </div>
              <p style={{color:DARK.mt,fontSize:13,marginTop:10}}>غيّر YourDatabaseName باسم الداتا بيز بتاعتك</p>
            </Card>

            <Card warn>
              <p style={{color:'#fef08a',fontWeight:700,marginBottom:12}}>الأخطاء الشائعة وحلولها:</p>
              {[
                {e:'connection refused (-1)',s:'الـ IP غلط، أو الـ API مش شغّال، أو الـ Firewall — راجع الخطوات السابقة'},
                {e:'WiFi Failed',s:'اسم الشبكة أو كلمة السر غلط، أو الشبكة 5GHz بدل 2.4GHz'},
                {e:'HTTP 500',s:'خطأ في الداتا بيز — اسم الأعمدة مش متطابق مع الكود'},
                {e:'HTTP 404',s:'الـ API URL غلط — تأكد من /api/sensorreadings'},
                {e:'Connecting...........',s:'الـ ESP مش لاقي الشبكة — تأكد إن الـ Hotspot شغّال وعلى 2.4GHz'},
                {e:'البيانات مش بتتحفظ رغم 200',s:'اسم الـ columns في SQL مختلف عن JSON — تأكد من التطابق'},
              ].map((r,i)=>(
                <div key={i} style={{borderBottom:`1px solid ${DARK.bd}`,paddingBottom:10,marginBottom:10}}>
                  <div style={{color:'#f87171',fontFamily:'monospace',fontSize:12,marginBottom:4}}>✗ {r.e}</div>
                  <div style={{color:DARK.tx,fontSize:13}}>→ {r.s}</div>
                </div>
              ))}
            </Card>

            <button onClick={()=>{setStep(0);setIp('');setIpRaw('');setIpExtracted('');setMinutes(1);setSsid('');setPass('');}}
              style={btnO}>🔄 البدء من جديد</button>
          </div>
        )}

        <footer style={{marginTop:50,textAlign:'center',borderTop:`1px solid ${DARK.bd}`,paddingTop:20,fontSize:12,color:DARK.mt}}>
          {BRAND}
        </footer>
      </div>
    </div>
  );
}
