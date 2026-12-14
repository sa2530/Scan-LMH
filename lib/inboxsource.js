// แหล่งจดหมายกลางของทุกหน้า: classic Outlook (ค่าเริ่มต้น) แล้วถอยไปใช้ไฟล์ DEMO ถ้าอ่านไม่ได้
// INBOX_SOURCE=demo บังคับใช้ไฟล์ DEMO data/inbox-emails.json
// เก็บแคชในหน่วยความจำเท่านั้น ไม่เขียนลงดิสก์
const OK_TTL = 3 * 60 * 1000; // อ่านสำเร็จ: ใช้ซ้ำ 3 นาที ไม่ให้เรียก Outlook ทุกครั้งที่เปิดหน้า
const FAIL_TTL = 15 * 1000; // อ่านไม่สำเร็จ: ลองใหม่ได้เร็วขึ้น

const REASONS = {
  OUTLOOK_UNAVAILABLE: 'เปิด classic Outlook ไม่ได้',
  OUTLOOK_READ_FAILED: 'อ่านจดหมายจาก classic Outlook ไม่สำเร็จ',
  OUTLOOK_BAD_OUTPUT: 'อ่านจดหมายจาก classic Outlook ไม่สำเร็จ',
  NOT_WINDOWS: 'เครื่องนี้ไม่ใช่ Windows',
};

function createInboxSource({ env, readData, readOutlookInbox }) {
  let cache = null; // { at, ttl, value }
  let inflight = null;

  async function load() {
    const want = String(env.INBOX_SOURCE || 'outlook').toLowerCase();
    if (want !== 'demo') {
      try {
        const inbox = await readOutlookInbox();
        return {
          ...inbox,
          source: 'outlook',
          source_text: `classic Outlook (Inbox ${inbox.window_days} วันล่าสุด อ่านอย่างเดียว) เทียบกับไฟล์ในโฟลเดอร์ data`,
          notice: null,
        };
      } catch (err) {
        // ไม่ลงรายละเอียดจดหมายใน log
        console.warn(`Outlook: ใช้ไฟล์ DEMO แทน (${err.message})`);
        const reason = REASONS[err.message] || 'อ่านจดหมายจาก classic Outlook ไม่สำเร็จ';
        const demo = readData('inbox-emails.json');
        return {
          ...demo,
          source: 'demo',
          source_text: `ไฟล์ DEMO data/inbox-emails.json (ใช้แทนเพราะ${reason})`,
          notice: reason,
        };
      }
    }
    const demo = readData('inbox-emails.json');
    return {
      ...demo,
      source: 'demo',
      source_text: 'ไฟล์ DEMO data/inbox-emails.json (ตั้งค่าให้ใช้ไฟล์ DEMO)',
      notice: null,
    };
  }

  function refresh() {
    if (!inflight) {
      inflight = load()
        .then((value) => {
          cache = { at: Date.now(), ttl: value.source === 'outlook' || want(env) === 'demo' ? OK_TTL : FAIL_TTL, value };
          return value;
        })
        .finally(() => { inflight = null; });
    }
    return inflight;
  }

  // อ่าน Outlook ครั้งแรกใช้เวลานาน (หลายสิบวินาทีถ้ากล่องจดหมายใหญ่)
  // จึงคืนค่าที่แคชไว้ทันที แล้วรีเฟรชเบื้องหลังเมื่อหมดอายุ
  async function getInbox() {
    if (cache) {
      if (Date.now() - cache.at >= cache.ttl) refresh().catch(() => {});
      return cache.value;
    }
    return refresh();
  }
  return { getInbox, warmUp: () => refresh().catch(() => {}), peekInbox: () => (cache ? cache.value : null) };
}

const want = (env) => String(env.INBOX_SOURCE || 'outlook').toLowerCase();

module.exports = { createInboxSource };
