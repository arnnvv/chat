import { cryptoStore } from "@chat/core/crypto-store";
import { encodeBase64 } from "@chat/core/encoding";
import { generateKeyId, generateOneTimePreKeyBatch, signSignedPreKey } from "@chat/core/engine";
import {
  certifyDevice,
  createPasskey,
  type PasskeyProof,
  passkeysAvailable,
  vouchForPasskey,
} from "@chat/core/passkey";
import {
  generateEd25519KeyPair,
  generateKemKeyPair,
  generateX25519KeyPair,
  type KeyPair,
} from "@chat/core/primitives";
import { sessionStore } from "@chat/core/session-store";
import { trustStore } from "@chat/core/trust-store";
import type { PublicDeviceInfo } from "@chat/core/types";
import { useNavigate } from "@solidjs/router";
import { createEffect, createMemo, createSignal, Show, useContext } from "solid-js";
import { toast } from "solid-sonner";

import { api } from "@/api";
import { checkDevice } from "@/chat";
import { OtherAccount } from "@/components/OtherAccount";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { KeyRound } from "@/components/ui/icons";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MemberContext } from "@/session";

function describeBrowser() {
  const agent = navigator.userAgent;
  const browser =
    ["Edg", "Firefox", "Chrome", "Safari"].find((n) => agent.includes(n)) ?? "Browser";
  const system =
    ["iPhone", "iPad", "Android", "Mac", "Windows", "Linux"].find((n) => agent.includes(n)) ??
    "device";
  return `${browser === "Edg" ? "Edge" : browser} on ${system}`;
}

interface PreparedPasskeySetup {
  account: Awaited<ReturnType<typeof api.devices>>;
  signingKeyPair: KeyPair;
  identityDhKeyPair: KeyPair;
}

interface CertifiedPasskey {
  userId: number;
  certificate: PasskeyProof;
  firstDevice: Uint8Array | null;
  ownDevices: PublicDeviceInfo[];
  signingKeyPair: KeyPair;
  identityDhKeyPair: KeyPair;
}

function showSetupError(error: unknown) {
  const message = error instanceof Error ? error.message : "An unknown error occurred.";
  toast.error(`Device setup failed: ${message}`);
}

export function SetupDevicePage() {
  const member = useContext(MemberContext);
  const navigate = useNavigate();
  const [isOtherAccount, setIsOtherAccount] = createSignal(false);
  const [deviceName, setDeviceName] = createSignal("");
  const [isPending, setIsPending] = createSignal(false);

  // null while we're still finding out.
  const [hasPasskeys, setHasPasskeys] = createSignal<boolean | null>(null);
  const [loadFailed, setLoadFailed] = createSignal(false);
  // Everything a passkey prompt needs is loaded up front, so the prompt can
  // open straight from the click.
  const [prepared, setPrepared] = createSignal<PreparedPasskeySetup | null>(null);
  const [approved, setApproved] = createSignal<CertifiedPasskey | null>(null);

  createEffect(
    createMemo(() => member().id),
    (id) => {
      let cancelled = false;

      const prepare = async () => {
        if ((await checkDevice({ id })) === "other-account") {
          if (!cancelled) {
            setIsOtherAccount(true);
          }
          return;
        }
        // Browser support isn't enough: the device needs something to hold the
        // passkey, such as Touch ID or Windows Hello.
        const available =
          passkeysAvailable() &&
          (await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable().catch(
            () => false,
          ));
        if (cancelled) {
          return;
        }
        setHasPasskeys(available);
        if (!available) {
          return;
        }

        const [account, existing] = await Promise.all([
          api.devices(),
          sessionStore.getIdentityKeys(),
        ]);
        if (!cancelled) {
          setPrepared({
            account,
            signingKeyPair: existing?.signingKeyPair ?? generateEd25519KeyPair(),
            identityDhKeyPair: existing?.dhKeyPair ?? generateX25519KeyPair(),
          });
        }
      };

      prepare().catch(() => {
        if (!cancelled) {
          setLoadFailed(true);
        }
      });
      return () => {
        cancelled = true;
      };
    },
  );

  const needsNewPasskey = () => prepared()?.account.passkeyPublicKeys.length === 0;

  // True while a passkey prompt is open, so a second click can't start another.
  const [isPrompting, setIsPrompting] = createSignal(false);

  const handlePasskey = async () => {
    const ready = prepared();
    if (!ready || isPrompting()) {
      return;
    }
    const user = member();
    const { account, signingKeyPair, identityDhKeyPair } = ready;
    const keys = {
      userId: user.id,
      identitySigningKey: encodeBase64(signingKeyPair.publicKey),
      identityDHKey: encodeBase64(identityDhKeyPair.publicKey),
    };
    setIsPrompting(true);

    // Nothing may be awaited before the prompt, or Safari refuses it.
    try {
      const earlier = approved();
      if (earlier) {
        void setUpDevice(earlier);
        return;
      }

      let result: CertifiedPasskey;
      if (needsNewPasskey()) {
        const publicKey = await createPasskey(keys, user.username);
        result = {
          userId: user.id,
          certificate: vouchForPasskey(keys, signingKeyPair.privateKey, publicKey),
          firstDevice: null,
          ownDevices: [],
          signingKeyPair,
          identityDhKeyPair,
        };
      } else {
        result = {
          userId: user.id,
          ...(await certifyDevice({
            keys,
            knownPublicKeys: account.passkeyPublicKeys,
          })),
          ownDevices: account.devices,
          signingKeyPair,
          identityDhKeyPair,
        };
      }
      // Kept so that retrying a failed upload doesn't prompt again.
      setApproved(result);
      void setUpDevice(result);
    } catch (error) {
      showSetupError(error);
    } finally {
      setIsPrompting(false);
    }
  };

  const handleSubmit = (e: SubmitEvent) => {
    e.preventDefault();
    if (!deviceName().trim()) {
      toast.error("Please enter a name for your device.");
      return;
    }
    void setUpDevice();
  };

  const setUpDevice = async (passkey?: CertifiedPasskey) => {
    const user = member();
    const name = deviceName().trim();
    setIsPending(true);
    try {
      const existingIdentityKeys = await sessionStore.getIdentityKeys();
      const previousSignedPreKey = await sessionStore.getActiveSignedPreKey();

      // With a passkey, use exactly the keys it signed.
      const signingKeyPair =
        passkey?.signingKeyPair ?? existingIdentityKeys?.signingKeyPair ?? generateEd25519KeyPair();
      const identityDhKeyPair =
        passkey?.identityDhKeyPair ?? existingIdentityKeys?.dhKeyPair ?? generateX25519KeyPair();
      const signedPreKeyId = generateKeyId();
      const signedPreKeyPair = generateX25519KeyPair();
      const kemKeyPair = generateKemKeyPair();
      const signedPreKeySignature = signSignedPreKey(
        signingKeyPair.privateKey,
        identityDhKeyPair.publicKey,
        signedPreKeyPair.publicKey,
        kemKeyPair.publicKey,
      );
      const oneTimePreKeys = generateOneTimePreKeyBatch();

      // Everything private is stored before anything is published, and
      // nothing old is retired until publishing worked.
      await cryptoStore.saveOwner(user.id);
      await sessionStore.saveIdentityKeys(signingKeyPair, identityDhKeyPair);
      await sessionStore.saveSignedPreKey(
        signedPreKeyId,
        signedPreKeyPair,
        kemKeyPair,
        signedPreKeySignature,
        { isActive: false },
      );
      await sessionStore.saveOneTimePreKeys(oneTimePreKeys);

      const { deviceId, syncFrom } = await api.publishDevice({
        devicePublicKey: encodeBase64(identityDhKeyPair.publicKey),
        identitySigningPublicKey: encodeBase64(signingKeyPair.publicKey),
        deviceName: name || describeBrowser(),
        passkeyCertificate: passkey?.certificate,
        signedPreKey: {
          keyId: signedPreKeyId,
          publicKey: encodeBase64(signedPreKeyPair.publicKey),
          kemPublicKey: encodeBase64(kemKeyPair.publicKey),
          signature: encodeBase64(signedPreKeySignature),
        },
        oneTimePreKeys: oneTimePreKeys.map((key) => ({
          keyId: key.id,
          publicKey: encodeBase64(key.keyPair.publicKey),
        })),
      });

      if (previousSignedPreKey) {
        await sessionStore.markSignedPreKeyInactive(previousSignedPreKey.id);
      }
      await sessionStore.saveSignedPreKey(
        signedPreKeyId,
        signedPreKeyPair,
        kemKeyPair,
        signedPreKeySignature,
        { isActive: true },
      );
      // Nothing older can be for this device, so there is no need to fetch it.
      await cryptoStore.saveSyncCursor(Math.max(syncFrom, await cryptoStore.getSyncCursor()));
      await cryptoStore.saveDeviceId(String(deviceId));
      if (passkey) {
        await trustStore.saveOwnPasskey(
          passkey.userId,
          passkey.certificate.passkeyPublicKey,
          passkey.firstDevice,
          passkey.ownDevices,
        );
      }
      toast.success("Device setup complete.");
      navigate("/dashboard");
    } catch (error) {
      showSetupError(error);
    } finally {
      setIsPending(false);
    }
  };

  return (
    <Show
      when={!isOtherAccount()}
      fallback={<OtherAccount onDone={() => window.location.reload()} />}
    >
      <div class="flex min-h-dvh items-center justify-center bg-background p-4">
        <Card class="w-full max-w-md px-2">
          <form onSubmit={handleSubmit}>
            <CardHeader>
              <CardTitle class="flex items-center gap-2 text-xl leading-tight">
                <KeyRound class="h-5 w-5 text-muted-foreground" />
                Secure Device Setup
              </CardTitle>
              <CardDescription>
                This device needs an identity key, signed pre-key, and one-time pre-keys before it
                can participate in Signal-style encrypted messaging.
              </CardDescription>
            </CardHeader>
            <Show when={hasPasskeys() === true}>
              <CardContent class="space-y-2">
                <Button
                  type="button"
                  class="w-full"
                  isLoading={isPending() || isPrompting() || (!prepared() && !loadFailed())}
                  disabled={!prepared()}
                  onClick={handlePasskey}
                >
                  {approved()
                    ? "Retry"
                    : needsNewPasskey()
                      ? "Create a passkey"
                      : "Set up with your passkey"}
                </Button>
                <Show when={loadFailed()}>
                  <p class="text-sm text-destructive" role="alert">
                    Couldn't load your account. Reload the page to retry.
                  </p>
                </Show>
              </CardContent>
            </Show>
            <Show when={hasPasskeys() === false}>
              <CardContent>
                <div class="space-y-2">
                  <Label for="device-name">Device Name</Label>
                  <Input
                    id="device-name"
                    name="device-name"
                    placeholder="e.g., My MacBook Pro, Personal Phone"
                    value={deviceName()}
                    onInput={(event) => setDeviceName(event.currentTarget.value)}
                    required
                    disabled={isPending()}
                  />
                </div>
              </CardContent>
              <CardFooter>
                <Button type="submit" class="w-full" isLoading={isPending()}>
                  {isPending() ? "Securing..." : "Save and Continue"}
                </Button>
              </CardFooter>
            </Show>
          </form>
        </Card>
      </div>
    </Show>
  );
}
