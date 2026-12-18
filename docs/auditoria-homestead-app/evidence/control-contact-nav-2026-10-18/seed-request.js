const Database=require("better-sqlite3");
const db=new Database("/app/data/homestead.sqlite");
const year=2026;
const c=db.prepare("SELECT last FROM request_counters WHERE year=?").get(year);
const last=c?c.last+1:1;
if(c) db.prepare("UPDATE request_counters SET last=? WHERE year=?").run(last,year);
else db.prepare("INSERT INTO request_counters(year,last) VALUES(?,?)").run(year,last);
const id=`HS-${year}-${String(last).padStart(6,"0")}`;
const now=new Date().toISOString();
db.prepare(`INSERT INTO service_requests (public_id,created_at,updated_at,status,name,phone,email,property,service,message,photos_json,facts_json,campaign_public_id,piece_public_id,utm_json,hs_ref,is_test)
VALUES (?,?,?,'NEW',?,?,?,'house','plumbing',?,'[]','','','','','',0)`).run(
  id,now,now,"A06 Contact Nav", "+50761239999", "a06-contact@example.invalid",
  "CONTROLLED contact-nav test. No customer send."
);
db.prepare("DELETE FROM automation_outbox WHERE correlation_id=?").run(id);
console.log(JSON.stringify({requestId:id,phone:"+50761239999"}));
db.close();
