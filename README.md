# Hütten-Manager (Firebase Chat & Event Platform)

![GitHub Release](https://img.shields.io/github/v/release/MasterX185/Huette-Dangstetten)


A full-featured, mobile-first web application designed for group coordination, real-time communication, and invitation management. Built with **vanilla JavaScript**, **Firebase** (Authentication, Cloud Firestore), and **Leaflet maps**. The Cloudflare Worker archives email jobs in a private GitHub repository, where GitHub Actions sends them through SMTP.

---

## User Guidelines & Support

* **General Support:** If you have any questions or need help navigating the platform, please reach out to one of the **Admins**.
* **Account Deletion & Password Resets:** To delete your account or request a password reset, contact the **IT-Admin**.
  > **Note:** For security reasons, Admins can manage or remove user accounts, but they cannot directly view or edit existing plain-text passwords. You can also change your password on your own by clicking the "Forgot Password" button.

---

## Features

### Real-Time Chat System
* **Global Chat (`global`):** Public chat room accessible to all authenticated users.
* **Tag-Based Group Channels (`#channel`):** Exclusive channels dynamically created by admins (e.g., `#Orga`, `#Küche`). Access is automatically restricted based on user tags.
* **Direct Messages (DMs):** Private 1-on-1 messaging between registered users.
* **Chat Media & Dictation:** Images can be uploaded through the authenticated image API; speech input uses the browser's speech-recognition feature where available.
* **Chat presence & receipts:** Online/last-seen and typing indicators use Firebase Realtime Database; messages show read receipts.
* **Chat polls:** Members can create polls with 2–6 options and change their vote; results update live. Admins can delete polls and their votes.
* **Chat moderation:** Admins can delete chat messages; Firestore rules enforce the admin-only permission.
* **Group Settings Panel:** In-chat admin panel for quick tag management, participant lookup, and channel deletion.

### Event Invitations & RSVP
* **Targeted Email Invitations:** Send customizable email invitations only to selected members; those same members are the only ones who can open the invitation in the portal.
* **Interactive Maps:** Integrated Leaflet / OpenStreetMap controls to set precise location pins or select from pre-saved locations.
* **URL & In-App RSVP:** Invited users can confirm (`Yes`) or decline (`No`) directly from email links or within the dashboard.
* **Live Guest List:** Real-time visibility into current responses and guest attendance counts.
* **Public Event Requests:** Visitors can submit an event request without an account. They receive a private key that grants access only to that request's status and its conversation with administrators. Admins can opt into emails for new requests; requesters receive emails when the team replies or changes the request status.

### Role-Based Access Control (RBAC) & User Management
* **User Roles:** Distinct privileges for standard `user` and `admin` roles.
* **Custom Tagging System:** Admins can create custom tags and assign them to users to grant channel access.
* **User Administration:** Admin tools to upgrade/downgrade roles, update tags, or permanently remove accounts.

### Blog & Profile Images
* **Admin Blog Editor:** Markdown formatting, live preview, embedded images, and blog editing for admins.
* **External Image Uploads:** Blog, profile, and chat images are uploaded through the Cloudflare Worker; the ImgBB key is never exposed to the browser.
* **Chat Avatars:** Profile images appear in direct-chat lists and beside chat messages, with initials as fallback.

### Getränkerangliste
* Hüttenfeste are identified by their existing invitation documents; no separate festival record is created.
* Admins can create, edit, archive, and delete drinks and flat rates, and record or void flat-rate purchases and individual drink issues for any account, including other admins.
* Each drink issue is explicitly a single purchase, a drink covered by a previously purchased flat rate, or a gift. Flat rates are event-specific; each purchase snapshots its price and covered drinks, and later purchases never change earlier entries.
* The rankings can be viewed overall or for one invitation and sorted by spending, drinks, single purchases, or flat rates. They show spending, all drink counts by issue type, gifts, and flat-rate purchases.
* Drink issues and flat-rate purchases are immutable ledger records; removing a booking marks it voided, excludes it from rankings, and preserves its audit trail. Catalog edits, archiving, and deletion are also captured in an admin-only audit log. Firestore rules restrict catalog changes and ledger writes to admins.

### Kasse & Verwaltung
* The admin panel starts with person selection, then shows drinks, flat rates, the live cart, and event-specific favorites. Ledger entries are grouped and filterable by day.
* Drink and flat-rate catalog management, purchases, and drink issues are handled in the admin panel instead of the leaderboard view.
* Admins can assign hut tasks to one or more users and view all tasks; users can see only tasks assigned to them and mark their own assignments complete.
* The Amazon shopping list stores HTTPS Amazon links and manually entered prices, totals all listed items against an admin-managed budget, and shows the remaining balance. Amazon prices are not fetched automatically.
* New Firestore collections: `hutTasks` (with per-user `completions`), `amazonShoppingItems`, and `adminPanelConfig/shoppingBudget`. Rules restrict management to admins and task reads/completions to assignees.

### App Experience
* **Expressive App Shell:** Theme-aware app bar and drawer menu with a link to the HüttenPortal landing page.
* **Personal Start Page:** Shows unread chat messages, unanswered invitations, and upcoming confirmed dates.
* **Navigation Choice:** Each user can switch between the drawer and a compact fixed bottom navigation; the bottom navigation is enabled by default and the preference is stored in Firestore.
* **Dark Mode:** Toggleable dark theme with system preference fallback and local persistence.
* **Personal Designs:** Thirty themes with light and dark modes, including Liquid Glass, Frosted Glass, Material 3 Expressive, dashboard, newspaper, terminal, and 8-bit arcade layouts. Design preferences are saved per user in Firestore; the recommended Forest design is the default.
* **Performance:** Static lightweight backgrounds, reduced blur cost, deferred third-party scripts, and guarded Firebase listener initialization.
* **Notifications:** Per-user email and push settings; configured web push notifications can appear while the app is closed, provided the device has an internet connection.
* **Navigation:** The browser and mobile back actions return within the app instead of immediately closing it.

---

## Tech Stack

| Domain | Technology |
| :--- | :--- |
| **Frontend** | HTML5, Modern CSS (Custom Properties / Flexbox / Grid), JavaScript ES6+ (Modules) |
| **Database & Auth** | Firebase Web SDK v10 (Cloud Firestore, Authentication with Redirect/Popup handling) |
| **Email Service** | GitHub REST API, GitHub Actions, SMTP |
| **Maps & Routing** | Leaflet.js / OpenStreetMap |
| **Date Pickers** | Flatpickr (German Localization) |

---

## Project Structure

```text
├── index.html        # Main HTML structure, modal views, and CSS variables/styles
├── app.js            # Main application logic, Firebase SDK setup, and real-time listeners
├── firestore.rules  # Firestore access rules
├── firebase.json    # Firebase CLI rules configuration
├── image-worker/     # Cloudflare Worker for authenticated external image uploads
├── CHANGELOG.md      # Chronological project changes
└── README.md         # Technical documentation and user guide
```

---

## Setup & Installation

### 1. Prerequisites
* A [Firebase Project](https://console.firebase.google.com/) with **Authentication** (Email/Password and the desired Google, Apple, and/or Microsoft sign-in providers) and **Cloud Firestore** enabled.
* A private `MasterX185/huette-dangstetten-email` repository with the SMTP GitHub Actions secrets configured.

### 2. Firebase Configuration
Update `app.js` with your project's configuration credentials:

```javascript
// Firebase Configuration (app.js)
const firebaseConfig = {
    apiKey: "YOUR_API_KEY",
    authDomain: "YOUR_PROJECT.firebaseapp.com",
    databaseURL: "https://YOUR_PROJECT-default-rtdb.REGION.firebasedatabase.app",
    projectId: "YOUR_PROJECT_ID",
    storageBucket: "YOUR_PROJECT.appspot.com",
    appId: "YOUR_APP_ID"
};

```

Einladungen, Blog-, Chat- und Event-Benachrichtigungen werden über den Cloudflare Worker als Markdown-Dateien im privaten E-Mail-Archiv abgelegt. GitHub Actions übernimmt den SMTP-Versand; Empfängeradressen werden nicht in den E-Mail-Headern veröffentlicht und pro Empfänger personalisiert. Bei Einladungen entspricht die E-Mail-Empfängerauswahl dem Zugriff auf die Einladung im Portal.

### 3. Cloudflare Worker konfigurieren
Der Worker ist unter `https://huettenportal-image-worker.j-s-schulze.workers.dev` deployed. Für den Versand müssen einmalig im Verzeichnis `image-worker/` folgende Werte gesetzt werden:

```bash
npx wrangler secret put FIREBASE_SERVICE_ACCOUNT_JSON
npx wrangler secret put GITHUB_TOKEN
```

`FIREBASE_SERVICE_ACCOUNT_JSON` ist der komplette JSON-Inhalt eines Firebase-Service-Accounts. `GITHUB_TOKEN` ist ein Fine-grained Personal Access Token mit Zugriff nur auf das Mail-Repository und den Berechtigungen `Contents: Read and write` sowie `Variables: Read and write`. Secrets niemals committen oder in `wrangler.toml` eintragen. Die Werte `SMTP_SERVER`, `SMTP_PORT`, `SMTP_USER` und `SMTP_PASSWORD` müssen als Actions Secrets im Mail-Repository hinterlegt werden.

Im Admin-Profil kann der globale E-Mail-Versand vorübergehend pausiert werden. Die Einstellung steuert die GitHub Actions Repository Variable `EMAIL_ENABLED` und wird vor dem SMTP-Versand im Workflow geprüft. Fehlt die Variable, bleibt der Versand aus Sicherheitsgründen deaktiviert. In-App-Inhalte bleiben während einer Pause verfügbar; bereits laufende SMTP-Versände werden nicht abgebrochen. Empfängeradressen werden im privaten E-Mail-Archiv gespeichert; halte dieses Repository privat.

Der Worker stellt außerdem `/event-request` bereit. Er speichert Event-Anfragen und die zugehörigen Gastnachrichten serverseitig mit dem vorhandenen Service-Account; hierfür sind keine öffentlichen Firestore-Regeln erforderlich. Nach Änderungen im Ordner `image-worker` neu deployen, z. B. mit `npx wrangler@3 deploy`.

### 4. Initializing the First Admin User
By default, newly registered users receive the `user` role. To elevate an account to **Admin**:

1. Register an account through the app UI or Google Sign-In.
2. Go to the **Firebase Console** $\rightarrow$ **Firestore Database** $\rightarrow$ `users` collection.
3. Select your user document and edit the `role` field:
   ```json
   {
     "role": "admin"
   }
   ```
4. Reload the web app. The **Admin** interface elements and management utilities will now be visible.

---

## Cloud Firestore Security Rules

The canonical rules are in [firestore.rules](firestore.rules) and [database.rules.json](database.rules.json). Users may update their own email, notification preferences, profile photo, and one of the approved design IDs; roles and group assignments remain admin-only. New accounts start with the recommended `forest` design and bottom navigation; existing accounts without a navigation preference are migrated to bottom navigation.

Deploy with Firebase CLI after selecting the correct project:

```sh
firebase deploy --only firestore:rules,database --project <project-id>
```

Alternatively, copy [firestore.rules](firestore.rules) into **Firebase Console > Firestore Database > Rules** and [database.rules.json](database.rules.json) into **Firebase Console > Realtime Database > Rules**.

---

## License

This project is licensed under the **MIT License**.






<a href="https://www.flaticon.com/de/kostenlose-icons/hutte" title="hütte Icons">Hütte Icons erstellt von kurdanfell - Flaticon</a>
