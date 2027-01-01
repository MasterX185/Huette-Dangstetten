package de.huette.dangstetten.portal;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.tasks.Task;
import com.google.firebase.FirebaseApp;
import com.google.firebase.FirebaseOptions;
import com.google.firebase.auth.AdditionalUserInfo;
import com.google.firebase.auth.AuthResult;
import com.google.firebase.auth.FirebaseAuth;
import com.google.firebase.auth.FirebaseAuthException;
import com.google.firebase.auth.FirebaseAuthMultiFactorException;
import com.google.firebase.auth.FirebaseUser;
import com.google.firebase.auth.GetTokenResult;
import com.google.firebase.auth.MultiFactorInfo;
import com.google.firebase.auth.MultiFactorResolver;
import com.google.firebase.auth.OAuthProvider;
import com.google.firebase.auth.TotpMultiFactorGenerator;
import java.util.ArrayList;
import java.util.List;

@CapacitorPlugin(name = "NativeGithubAuth")
public class NativeGithubAuthPlugin extends Plugin {
    private MultiFactorResolver pendingResolver;
    private String pendingReauthenticationUid;

    private FirebaseAuth getFirebaseAuth(PluginCall call) {
        if (FirebaseApp.getApps(getContext()).isEmpty()) {
            JSObject options = call.getObject("firebaseOptions");
            String apiKey = options == null ? "" : options.optString("apiKey", "");
            String appId = options == null ? "" : options.optString("appId", "");
            String projectId = options == null ? "" : options.optString("projectId", "");
            if (apiKey.isEmpty() || appId.isEmpty() || projectId.isEmpty()) {
                call.reject("Firebase-Anmeldung ist nicht konfiguriert. Prüfe die Firebase-Konfiguration dieser App.");
                return null;
            }
            FirebaseOptions.Builder builder = new FirebaseOptions.Builder()
                .setApiKey(apiKey)
                .setApplicationId(appId)
                .setProjectId(projectId);
            String messagingSenderId = options.optString("messagingSenderId", "");
            String storageBucket = options.optString("storageBucket", "");
            if (!messagingSenderId.isEmpty()) builder.setGcmSenderId(messagingSenderId);
            if (!storageBucket.isEmpty()) builder.setStorageBucket(storageBucket);
            FirebaseApp.initializeApp(getContext(), builder.build());
        }
        try {
            return FirebaseAuth.getInstance();
        } catch (IllegalStateException error) {
            call.reject("Firebase konnte für diese Android-App nicht gestartet werden: " + error.getMessage(), error);
            return null;
        }
    }

    @PluginMethod
    public void signIn(PluginCall call) {
        pendingResolver = null;
        pendingReauthenticationUid = null;
        FirebaseAuth auth = getFirebaseAuth(call);
        if (auth == null) return;
        try {
            Task<AuthResult> pendingResultTask = auth.getPendingAuthResult();
            if (pendingResultTask != null) {
                handleSignInTask(call, pendingResultTask);
                return;
            }
            OAuthProvider.Builder provider = OAuthProvider.newBuilder("github.com");
            List<String> scopes = new ArrayList<>();
            scopes.add("user:email");
            provider.setScopes(scopes);
            handleSignInTask(call, auth.startActivityForSignInWithProvider(getActivity(), provider.build()));
        } catch (RuntimeException error) {
            call.reject("GitHub-Anmeldung konnte auf Android nicht geöffnet werden: " + error.getMessage(), error);
        }
    }

    private void handleSignInTask(PluginCall call, Task<AuthResult> task) {
        task.addOnSuccessListener(result -> resolveAuthenticatedUser(call, result))
            .addOnFailureListener(error -> handleAuthenticationFailure(call, error, false, null));
    }

    @PluginMethod
    public void reauthenticate(PluginCall call) {
        FirebaseAuth auth = getFirebaseAuth(call);
        if (auth == null) return;
        FirebaseUser currentUser = auth.getCurrentUser();
        String expectedUid = call.getString("expectedUid", "");
        if (currentUser == null || expectedUid.isEmpty() || !expectedUid.equals(currentUser.getUid())) {
            call.reject("Die angemeldete Portal-Sitzung hat sich geändert. Melde dich erneut an.");
            return;
        }

        pendingResolver = null;
        pendingReauthenticationUid = expectedUid;
        try {
            Task<AuthResult> pendingResultTask = auth.getPendingAuthResult();
            if (pendingResultTask != null) {
                handleReauthenticationTask(call, pendingResultTask, expectedUid);
                return;
            }
            OAuthProvider.Builder provider = OAuthProvider.newBuilder("github.com");
            List<String> scopes = new ArrayList<>();
            scopes.add("user:email");
            provider.setScopes(scopes);
            handleReauthenticationTask(call, currentUser.startActivityForReauthenticateWithProvider(getActivity(), provider.build()), expectedUid);
        } catch (RuntimeException error) {
            call.reject("GitHub-Bestätigung konnte auf Android nicht geöffnet werden: " + error.getMessage(), error);
        }
    }

    private void handleReauthenticationTask(PluginCall call, Task<AuthResult> task, String expectedUid) {
        task
            .addOnSuccessListener(result -> {
                if (result.getUser() == null || !expectedUid.equals(result.getUser().getUid())) {
                    pendingReauthenticationUid = null;
                    call.reject("Das GitHub-Konto stimmt nicht mit dem angemeldeten Portal-Konto überein.");
                    return;
                }
                pendingReauthenticationUid = null;
                resolveAuthenticatedUser(call, result, expectedUid);
            })
            .addOnFailureListener(error -> handleAuthenticationFailure(call, error, true, expectedUid));
    }

    private void handleAuthenticationFailure(PluginCall call, Exception error, boolean reauthentication, String expectedUid) {
        if (error instanceof FirebaseAuthMultiFactorException) {
            pendingResolver = ((FirebaseAuthMultiFactorException) error).getResolver();
            pendingReauthenticationUid = reauthentication ? expectedUid : null;
            try {
                call.resolve(createChallengeResult(pendingResolver, reauthentication));
            } catch (Exception serializationError) {
                pendingResolver = null;
                pendingReauthenticationUid = null;
                call.reject("Die verfügbaren zweiten Faktoren konnten nicht gelesen werden.", serializationError);
            }
            return;
        }
        pendingResolver = null;
        pendingReauthenticationUid = null;
        call.reject(error.getMessage() == null
            ? reauthentication ? "GitHub-Bestätigung fehlgeschlagen." : "GitHub-Anmeldung fehlgeschlagen."
            : error.getMessage(), error);
    }

    @PluginMethod
    public void resolveTotpChallenge(PluginCall call) {
        MultiFactorResolver resolver = pendingResolver;
        String factorUid = call.getString("factorUid", "");
        String code = call.getString("code", "").trim();
        if (resolver == null) {
            call.reject("Die Zwei-Faktor-Anfrage ist abgelaufen. Starte die GitHub-Anmeldung erneut.");
            return;
        }
        if (!factorUid.matches("[A-Za-z0-9_-]{1,256}") || !code.matches("\\d{6}")) {
            call.reject("Wähle einen Authenticator und gib einen sechsstelligen aktuellen Code ein.");
            return;
        }
        boolean factorAvailable = resolver.getHints().stream().anyMatch(hint ->
            TotpMultiFactorGenerator.FACTOR_ID.equals(hint.getFactorId()) && factorUid.equals(hint.getUid()));
        if (!factorAvailable) {
            call.reject("Der ausgewählte TOTP-Authenticator gehört nicht zu dieser Anmeldung.");
            return;
        }

        resolver.resolveSignIn(TotpMultiFactorGenerator.getAssertionForSignIn(factorUid, code))
            .addOnSuccessListener(result -> {
                String expectedUid = pendingReauthenticationUid;
                pendingResolver = null;
                pendingReauthenticationUid = null;
                resolveAuthenticatedUser(call, result, expectedUid);
            })
            .addOnFailureListener(error -> {
                if (error instanceof FirebaseAuthException &&
                    ((FirebaseAuthException) error).getErrorCode().contains("SESSION_EXPIRED")) {
                    pendingResolver = null;
                    pendingReauthenticationUid = null;
                }
                call.reject(error.getMessage() == null ? "Der Authenticator-Code wurde nicht bestätigt." : error.getMessage(), error);
            });
    }

    @PluginMethod
    public void cancelMfaChallenge(PluginCall call) {
        pendingResolver = null;
        pendingReauthenticationUid = null;
        call.resolve();
    }

    @PluginMethod
    public void signOut(PluginCall call) {
        pendingResolver = null;
        pendingReauthenticationUid = null;
        FirebaseAuth auth = getFirebaseAuth(call);
        if (auth == null) return;
        auth.signOut();
        call.resolve();
    }

    private JSObject createChallengeResult(MultiFactorResolver resolver, boolean reauthentication) throws Exception {
        if (resolver == null) throw new IllegalStateException("Firebase hat keinen MFA-Resolver bereitgestellt.");
        JSArray hints = new JSArray();
        for (MultiFactorInfo hint : resolver.getHints()) {
            JSObject item = new JSObject();
            item.put("uid", hint.getUid());
            item.put("displayName", hint.getDisplayName());
            item.put("factorId", hint.getFactorId());
            hints.put(item);
        }
        JSObject result = new JSObject();
        result.put("mfaRequired", true);
        result.put("reauthentication", reauthentication);
        result.put("hints", hints);
        return result;
    }

    private void resolveAuthenticatedUser(PluginCall call, AuthResult authResult) {
        resolveAuthenticatedUser(call, authResult, null);
    }

    private void resolveAuthenticatedUser(PluginCall call, AuthResult authResult, String expectedUid) {
        FirebaseUser user = authResult.getUser();
        if (user == null) {
            call.reject("Firebase hat keinen angemeldeten GitHub-Nutzer zurückgegeben.");
            return;
        }
        if (expectedUid != null && !expectedUid.equals(user.getUid())) {
            call.reject("Das GitHub-Konto stimmt nicht mit dem angemeldeten Portal-Konto überein.");
            return;
        }
        AdditionalUserInfo additionalInfo = authResult.getAdditionalUserInfo();
        user.getIdToken(true)
            .addOnSuccessListener(tokenResult -> resolveTokenResult(call, user, tokenResult, additionalInfo, expectedUid != null))
            .addOnFailureListener(error -> {
                if (expectedUid == null) FirebaseAuth.getInstance().signOut();
                call.reject("Firebase-Sitzung konnte nicht sicher bestätigt werden.", error);
            });
    }

    private void resolveTokenResult(PluginCall call, FirebaseUser user, GetTokenResult tokenResult, AdditionalUserInfo additionalInfo, boolean reauthenticated) {
        String idToken = tokenResult.getToken();
        if (idToken == null || idToken.isEmpty()) {
            if (!reauthenticated) FirebaseAuth.getInstance().signOut();
            call.reject("Firebase hat kein gültiges Sitzungstoken zurückgegeben.");
            return;
        }
        JSObject result = new JSObject();
        result.put("uid", user.getUid());
        result.put("idToken", idToken);
        result.put("isNewUser", additionalInfo != null && additionalInfo.isNewUser());
        result.put("reauthenticated", reauthenticated);
        call.resolve(result);
    }
}