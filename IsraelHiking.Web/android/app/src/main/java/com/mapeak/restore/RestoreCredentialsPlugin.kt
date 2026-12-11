package com.mapeak.restore

import android.util.Base64
import androidx.core.content.ContextCompat
import androidx.credentials.ClearCredentialStateRequest
import androidx.credentials.CreateCredentialResponse
import androidx.credentials.CreateRestoreCredentialRequest
import androidx.credentials.CredentialManager
import androidx.credentials.CredentialManagerCallback
import androidx.credentials.GetCredentialRequest
import androidx.credentials.GetCredentialResponse
import androidx.credentials.GetRestoreCredentialOption
import androidx.credentials.RestoreCredential
import androidx.credentials.exceptions.ClearCredentialException
import androidx.credentials.exceptions.CreateCredentialException
import androidx.credentials.exceptions.GetCredentialException
import androidx.credentials.exceptions.NoCredentialException
import androidx.credentials.exceptions.restorecredential.E2eeUnavailableException
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import org.json.JSONArray
import org.json.JSONObject
import java.security.SecureRandom

/**
 * Signs the user back in on a new device through Android's Restore Credentials, which Google Play
 * requires of apps with sign-in. The restore key carries the user id it was created with, and no
 * server verifies it, so that id is all the app gets back.
 *
 * This is a self contained plugin so that it can later be moved out into its own capacitor plugin -
 * it must not depend on anything else in the app.
 */
@CapacitorPlugin(name = "RestoreCredentials")
class RestoreCredentialsPlugin : Plugin() {

    private val credentialManager by lazy { CredentialManager.create(context) }

    /**
     * Creates the restore key, replacing the one there is, so that the user id is restored on the
     * next device. The id has to fit in the 64 bytes WebAuthn allows a user handle.
     */
    @Suppress("unused")
    @PluginMethod
    fun createRestoreCredential(call: PluginCall) {
        val userId = call.getString("userId")
        if (userId.isNullOrBlank()) {
            call.reject("userId is required")
            return
        }
        val userName = call.getString("userName") ?: userId
        createRestoreCredential(call, creationRequestJson(userId, userName), true)
    }

    /**
     * The user id of the restore key the previous device backed up, or nothing when there is none.
     */
    @Suppress("unused")
    @PluginMethod
    fun getRestoreCredential(call: PluginCall) {
        val request = GetCredentialRequest(listOf(GetRestoreCredentialOption(authenticationRequestJson())))
        credentialManager.getCredentialAsync(context, request, null, ContextCompat.getMainExecutor(context),
            object : CredentialManagerCallback<GetCredentialResponse, GetCredentialException> {
                override fun onResult(result: GetCredentialResponse) {
                    val credential = result.credential as? RestoreCredential
                    if (credential == null) {
                        call.resolve(JSObject())
                        return
                    }
                    call.resolve(JSObject().put("userId", toUserId(credential.authenticationResponseJson)))
                }

                override fun onError(e: GetCredentialException) {
                    if (e is NoCredentialException) {
                        call.resolve(JSObject())
                        return
                    }
                    call.reject("Failed to get the restore credential: ${e.message}", e)
                }
            })
    }

    /**
     * Deletes the restore key, so that signing out on this device is not undone on the next one.
     */
    @Suppress("unused")
    @PluginMethod
    fun clearRestoreCredential(call: PluginCall) {
        val request = ClearCredentialStateRequest(ClearCredentialStateRequest.TYPE_CLEAR_RESTORE_CREDENTIAL)
        credentialManager.clearCredentialStateAsync(request, null, ContextCompat.getMainExecutor(context),
            object : CredentialManagerCallback<Void?, ClearCredentialException> {
                override fun onResult(result: Void?) {
                    call.resolve()
                }

                override fun onError(e: ClearCredentialException) {
                    call.reject("Failed to clear the restore credential: ${e.message}", e)
                }
            })
    }

    /**
     * Falls back to a key kept on the device only when cloud backup needs end to end encryption the
     * user has not set up (no screen lock), as Google asks - such a key still moves in a device to
     * device transfer.
     */
    private fun createRestoreCredential(call: PluginCall, requestJson: String, isCloudBackupEnabled: Boolean) {
        val request = CreateRestoreCredentialRequest(requestJson, isCloudBackupEnabled)
        credentialManager.createCredentialAsync(context, request, null, ContextCompat.getMainExecutor(context),
            object : CredentialManagerCallback<CreateCredentialResponse, CreateCredentialException> {
                override fun onResult(result: CreateCredentialResponse) {
                    call.resolve()
                }

                override fun onError(e: CreateCredentialException) {
                    if (e is E2eeUnavailableException && isCloudBackupEnabled) {
                        createRestoreCredential(call, requestJson, false)
                        return
                    }
                    call.reject("Failed to create the restore credential: ${e.message}", e)
                }
            })
    }

    /**
     * WebAuthn PublicKeyCredentialCreationOptionsJSON, with the user id as the user handle.
     */
    private fun creationRequestJson(userId: String, userName: String): String {
        return JSONObject()
            .put("challenge", randomChallenge())
            .put("rp", JSONObject().put("id", RELYING_PARTY_ID).put("name", RELYING_PARTY_NAME))
            .put("user", JSONObject()
                .put("id", toBase64Url(userId.toByteArray(Charsets.UTF_8)))
                .put("name", userName)
                .put("displayName", userName))
            .put("pubKeyCredParams", JSONArray()
                .put(JSONObject().put("type", "public-key").put("alg", -7))
                .put(JSONObject().put("type", "public-key").put("alg", -257)))
            .put("timeout", TIMEOUT_MILLISECONDS)
            .put("attestation", "none")
            .put("excludeCredentials", JSONArray())
            .put("authenticatorSelection", JSONObject()
                .put("authenticatorAttachment", "platform")
                .put("requireResidentKey", true)
                .put("residentKey", "required")
                .put("userVerification", "required"))
            .toString()
    }

    /**
     * WebAuthn PublicKeyCredentialRequestOptionsJSON.
     */
    private fun authenticationRequestJson(): String {
        return JSONObject()
            .put("challenge", randomChallenge())
            .put("rpId", RELYING_PARTY_ID)
            .put("allowCredentials", JSONArray())
            .put("timeout", TIMEOUT_MILLISECONDS)
            .put("userVerification", "required")
            .toString()
    }

    /**
     * The user handle of the WebAuthn assertion, which is the user id the key was created with.
     */
    private fun toUserId(authenticationResponseJson: String): String {
        val userHandle = JSONObject(authenticationResponseJson).getJSONObject("response").getString("userHandle")
        return String(Base64.decode(userHandle, Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP), Charsets.UTF_8)
    }

    private fun randomChallenge(): String {
        val bytes = ByteArray(32)
        SecureRandom().nextBytes(bytes)
        return toBase64Url(bytes)
    }

    private fun toBase64Url(bytes: ByteArray): String {
        return Base64.encodeToString(bytes, Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP)
    }

    companion object {
        /**
         * Has to be a domain whose assetlinks.json grants this app get_login_creds.
         */
        private const val RELYING_PARTY_ID = "mapeak.com"
        private const val RELYING_PARTY_NAME = "Mapeak"
        private const val TIMEOUT_MILLISECONDS = 60000
    }
}
