package de.huette.dangstetten.portal;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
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

    @PluginMethod
    public void signIn(PluginCall call) {
        pendingResolver = null;
        FirebaseAuth auth = FirebaseAuth.getInstance();
        OAuthProvider.Builder provider = OAuthProvider.newBuilder("github.com");
        List<String> scopes = new ArrayList<>();
        scopes.add("user:email");
        provider.setScopes(scopes);
        auth.startActivityForSignInWithProvider(getActivity(), provider.build())
            .addOnSuccessListener(result -> resolveAuthenticatedUser(call, result))
            .addOnFailureListener(error -> {
                if (error instanceof FirebaseAuthMultiFactorException) {
                    FirebaseAuthMultiFactorException mfaError = (FirebaseAuthMultiFactorException) error;
                    pendingResolver = mfaError.getResolver();
                    try {
                        call.resolve(createChallengeResult(pendingResolver));
                    } catch (Exception serializationError) {
                        pendingResolver = null;
                        call.reject("Die verfügbaren zweiten Faktoren konnten nicht gelesen werden.", serializationError);
                    }
                    return;
                }
                pendingResolver = null;
                call.reject(error.getMessage() == null ? "GitHub-Anmeldung fehlgeschlagen." : error.getMessage(), error);
            });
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
                pendingResolver = null;
                resolveAuthenticatedUser(call, result);
            })
            .addOnFailureListener(error -> {
                if (error instanceof FirebaseAuthException &&
                    ((FirebaseAuthException) error).getErrorCode().contains("SESSION_EXPIRED")) {
                    pendingResolver = null;
                }
                call.reject(error.getMessage() == null ? "Der Authenticator-Code wurde nicht bestätigt." : error.getMessage(), error);
            });
    }

    @PluginMethod
    public void cancelMfaChallenge(PluginCall call) {
        pendingResolver = null;
        call.resolve();
    }

    @PluginMethod
    public void signOut(PluginCall call) {
        pendingResolver = null;
        FirebaseAuth.getInstance().signOut();
        call.resolve();
    }

    private JSObject createChallengeResult(MultiFactorResolver resolver) throws Exception {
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
        result.put("hints", hints);
        return result;
    }

    private void resolveAuthenticatedUser(PluginCall call, AuthResult authResult) {
        FirebaseUser user = authResult.getUser();
        if (user == null) {
            call.reject("Firebase hat keinen angemeldeten GitHub-Nutzer zurückgegeben.");
            return;
        }
        AdditionalUserInfo additionalInfo = authResult.getAdditionalUserInfo();
        user.getIdToken(true)
            .addOnSuccessListener(tokenResult -> resolveTokenResult(call, user, tokenResult, additionalInfo))
            .addOnFailureListener(error -> {
                FirebaseAuth.getInstance().signOut();
                call.reject("Firebase-Sitzung konnte nicht sicher bestätigt werden.", error);
            });
    }

    private void resolveTokenResult(PluginCall call, FirebaseUser user, GetTokenResult tokenResult, AdditionalUserInfo additionalInfo) {
        String idToken = tokenResult.getToken();
        if (idToken == null || idToken.isEmpty()) {
            FirebaseAuth.getInstance().signOut();
            call.reject("Firebase hat kein gültiges Sitzungstoken zurückgegeben.");
            return;
        }
        JSObject result = new JSObject();
        result.put("uid", user.getUid());
        result.put("idToken", idToken);
        result.put("isNewUser", additionalInfo != null && additionalInfo.isNewUser());
        call.resolve(result);
    }
}