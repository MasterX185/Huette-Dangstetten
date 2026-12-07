
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import { doc, getDoc } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

// auth und db aus deiner bestehenden Firebase-Initialisierung verwenden.
// Keine zweite initializeApp()-Instanz erzeugen.

document.documentElement.classList.add("admin-checking");

onAuthStateChanged(auth, async (user) => {
    if (!user) {
        window.location.replace("index.html");
        return;
    }

    try {
        const userRef = doc(db, "users", user.uid);
        const userSnap = await getDoc(userRef);

        const isAdmin =
            userSnap.exists() &&
            userSnap.data().role === "admin";

        if (!isAdmin) {
            document.body.innerHTML = `
                <main class="access-denied">
                    <h1>Zugriff verweigert</h1>
                    <p>
                        Du hast keine Berechtigung,
                        das Admin-Panel aufzurufen.
                    </p>
                    <a href="index.html">Zurück zur Startseite</a>
                </main>
            `;
            document.documentElement.classList.remove("admin-checking");
            return;
        }

        // Zugriff freigeben
        document.documentElement.classList.remove("admin-checking");
        document.body.classList.add("admin-authorized");

        // Erst ab hier Admin-Funktionen initialisieren.
        initializeAdminPanel();

    } catch (error) {
        console.error("Fehler bei der Admin-Prüfung:", error);

        document.body.innerHTML = `
            <main class="access-denied">
                <h1>Zugriff nicht möglich</h1>
                <p>Die Berechtigung konnte nicht überprüft werden.</p>
                <a href="index.html">Zurück zur Startseite</a>
            </main>
        `;

        document.documentElement.classList.remove("admin-checking");
    }
});
