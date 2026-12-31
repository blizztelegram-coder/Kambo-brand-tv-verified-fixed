# Kambo Brand Tv 🎬

Jukwaa rasmi la video na filamu la **Kambo Brand Tv** (Bongo Movies, Series, Muziki, na Admin Studio yenye usimamizi kamili).

---

## 🚀 Maelekezo ya Setup ya Firebase

Programu hii inatumia **Firebase Firestore** na **Firebase Authentication (Google Sign-In)**.

### 1. Taarifa za Mradi wa Firebase
- **Firebase Project ID:** `gen-lang-client-0068777542`
- **Firestore Database ID:** `ai-studio-kambobrandtvclon-d3aec769-ac48-442f-865a-4d32fbe27532`
- **Mmiliki / Admin Mkuu wa Google:** `kambobrandtv@gmail.com`

Faili la usanidi (`firebase-applet-config.json`) limejumuishwa na limeunganishwa kiotomatiki:
```json
{
  "projectId": "gen-lang-client-0068777542",
  "appId": "1:862660897715:web:1de6cf98b3e754bd9339c6",
  "apiKey": "AIzaSyAlcvbaTfKwSkjBJRAI8Ed77x0dD38c3fM",
  "authDomain": "gen-lang-client-0068777542.firebaseapp.com",
  "firestoreDatabaseId": "ai-studio-kambobrandtvclon-d3aec769-ac48-442f-865a-4d32fbe27532",
  "storageBucket": "gen-lang-client-0068777542.firebasestorage.app",
  "messagingSenderId": "862660897715"
}
```

### 2. Ruhusa za Domain (Authorized Domains)
Ili Google Sign-in ifanye kazi bila hitilafu:
1. Fungua **Firebase Console**: [https://console.firebase.google.com/](https://console.firebase.google.com/)
2. Chagua mradi `gen-lang-client-0068777542` -> nenda **Authentication** -> **Settings** -> **Authorized domains**.
3. Hakikisha domain za hosting (mfano Render URL, domain yako binafsi, au Cloud Run URL) zimeongezwa kwenye orodha hiyo.

### 3. Sheria za Firestore (Security Rules)
Sheria za ulinzi zipo kwenye faili la `firestore.rules` na zimewekwa kulinda data za watumiaji na kumruhusu `kambobrandtv@gmail.com` tu kufanya mabadiliko ya Admin.

---

## ⚙️ Environment Variables (Kwenye Render / Cloud Server)

Weka environment variables zifuatazo:

```env
# Admin Credentials
ADMIN_EMAIL="kambobrandtv@gmail.com"
ADMIN_PASSWORD="WekaNenoLaSiriImaraHapa"
ADMIN_NAME="Kambo Brand Admin"
ADMIN_PATH="k9x7m2p4zb"

# AI Guide
GEMINI_API_KEY="YakoYaGemini"

# Firebase Config
FIREBASE_PROJECT_ID="gen-lang-client-0068777542"
FIREBASE_DATABASE_ID="ai-studio-kambobrandtvclon-d3aec769-ac48-442f-865a-4d32fbe27532"

# Cloudflare R2 (Uhifadhi wa Video na Picha - Hiari)
R2_ACCOUNT_ID=""
R2_ACCESS_KEY_ID=""
R2_SECRET_ACCESS_KEY=""
R2_BUCKET_NAME=""
R2_PUBLIC_DOMAIN=""

# HarakaPay (Malipo ya Mitandao ya Simu - Hiari)
HARAKAPAY_API_KEY=""
```

---

## 🛠️ Kuanzisha Programu (Run Locally)

```bash
# Sakinisha vifurushi
npm install

# Anzisha server ya maendeleo
npm run dev

# Kujenga kwa ajili ya uzalishaji (Production Build)
npm run build
npm start
```
