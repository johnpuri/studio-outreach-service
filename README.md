# 📨 Studio Outreach Service
> **Screenshot-First Inline CID Mailer & 14-Day Tokenized Preview Gateway**  
> GitHub Repository: [github.com/johnpuri/studio-outreach-service](https://github.com/johnpuri/studio-outreach-service)

---

## 🎯 Role in Microservices Topology
The **Outreach Service** handles client communication, inbox deliverability, and the secure preview gateway.
1. **Screenshot-First, Link-on-Request Email Engine:**
   - Dispatches MIME `multipart/related` emails using authenticated custom domain SMTP.
   - Embeds side-by-side comparison JPEG as an **inline CID attachment**.
   - Contains **ZERO external links** or click-tracking redirects in Email 1 to guarantee 99%+ deliverability and avoid phishing flags.
2. **Tokenized 14-Day Preview Gateway:**
   - When an owner replies positively ("Yes, send it"), the operator unlocks a signed 14-day JWT URL.
   - Serves the compiled Astro concept with a fixed disclosure banner ("Private Concept Preview for Business Owner").
   - Auto-expires after 14 days or when live rollout begins.
