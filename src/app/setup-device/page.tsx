"use client";

import { KeyRound } from "lucide-react";
import { useRouter } from "next/navigation";
import {
  type FormEvent,
  type JSX,
  useEffect,
  useState,
  useTransition,
} from "react";
import { toast } from "sonner";
import { getPasskeySetupAction, publishKeyBundleAction } from "@/actions";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  generateKeyId,
  generateOneTimePreKeyBatch,
  signSignedPreKey,
} from "@/lib/crypto/client";
import {
  certifyDevice,
  createPasskey,
  type PasskeyProof,
  passkeysAvailable,
  vouchForPasskey,
} from "@/lib/crypto/passkey";
import {
  generateEd25519KeyPair,
  generateKemKeyPair,
  generateX25519KeyPair,
  type KeyPair,
} from "@/lib/crypto/primitives";
import { sessionStore } from "@/lib/crypto/session-store";
import { trustStore } from "@/lib/crypto/trust-store";
import { cryptoStore } from "@/lib/crypto-store";
import { encodeBase64 } from "@/lib/encoding";
import type { PublicDeviceInfo } from "@/lib/safe-user";

function describeBrowser() {
  const agent = navigator.userAgent;
  const browser =
    ["Edg", "Firefox", "Chrome", "Safari"].find((n) => agent.includes(n)) ??
    "Browser";
  const system =
    ["iPhone", "iPad", "Android", "Mac", "Windows", "Linux"].find((n) =>
      agent.includes(n),
    ) ?? "device";
  return `${browser === "Edg" ? "Edge" : browser} on ${system}`;
}

interface PreparedPasskeySetup {
  account: NonNullable<Awaited<ReturnType<typeof getPasskeySetupAction>>>;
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
  const message =
    error instanceof Error ? error.message : "An unknown error occurred.";
  toast.error(`Device setup failed: ${message}`);
}

export default function SetupDevicePage() {
  const router = useRouter();
  const [deviceName, setDeviceName] = useState("");
  const [isPending, startTransition] = useTransition();

  // null while we're still finding out.
  const [hasPasskeys, setHasPasskeys] = useState<boolean | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  // Everything a passkey prompt needs is loaded up front, so the prompt can
  // open straight from the click.
  const [prepared, setPrepared] = useState<PreparedPasskeySetup | null>(null);
  const [approved, setApproved] = useState<CertifiedPasskey | null>(null);

  useEffect(() => {
    let cancelled = false;

    const prepare = async () => {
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
        getPasskeySetupAction(),
        sessionStore.getIdentityKeys(),
      ]);
      if (!cancelled && !account) {
        setLoadFailed(true);
      }
      if (!cancelled && account) {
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
  }, []);

  const needsNewPasskey = prepared?.account.passkeyPublicKeys.length === 0;

  // True while a passkey prompt is open, so a second click can't start another.
  const [isPrompting, setIsPrompting] = useState(false);

  const handlePasskey = async () => {
    if (!prepared || isPrompting) {
      return;
    }
    const { account, signingKeyPair, identityDhKeyPair } = prepared;
    const keys = {
      userId: account.userId,
      identitySigningKey: encodeBase64(signingKeyPair.publicKey),
      identityDHKey: encodeBase64(identityDhKeyPair.publicKey),
    };
    setIsPrompting(true);

    // Nothing may be awaited before the prompt, or Safari refuses it.
    try {
      if (approved) {
        setUpDevice(approved);
        return;
      }

      let result: CertifiedPasskey;
      if (needsNewPasskey) {
        const publicKey = await createPasskey(keys, account.username);
        result = {
          userId: account.userId,
          certificate: vouchForPasskey(
            keys,
            signingKeyPair.privateKey,
            publicKey,
          ),
          firstDevice: null,
          ownDevices: [],
          signingKeyPair,
          identityDhKeyPair,
        };
      } else {
        result = {
          userId: account.userId,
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
      setUpDevice(result);
    } catch (error) {
      showSetupError(error);
    } finally {
      setIsPrompting(false);
    }
  };

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!deviceName.trim()) {
      toast.error("Please enter a name for your device.");
      return;
    }
    setUpDevice();
  };

  const setUpDevice = (passkey?: CertifiedPasskey) => {
    startTransition(async () => {
      try {
        const existingIdentityKeys = await sessionStore.getIdentityKeys();
        const previousSignedPreKey = await sessionStore.getActiveSignedPreKey();

        // With a passkey, use exactly the keys it signed.
        const signingKeyPair =
          passkey?.signingKeyPair ??
          existingIdentityKeys?.signingKeyPair ??
          generateEd25519KeyPair();
        const identityDhKeyPair =
          passkey?.identityDhKeyPair ??
          existingIdentityKeys?.dhKeyPair ??
          generateX25519KeyPair();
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

        await sessionStore.saveIdentityKeys(signingKeyPair, identityDhKeyPair);
        if (previousSignedPreKey) {
          await sessionStore.markSignedPreKeyInactive(previousSignedPreKey.id);
        }
        await sessionStore.saveSignedPreKey(
          signedPreKeyId,
          signedPreKeyPair,
          kemKeyPair,
          signedPreKeySignature,
        );
        await sessionStore.replaceOneTimePreKeys(oneTimePreKeys);

        const publishResult = await publishKeyBundleAction({
          devicePublicKey: encodeBase64(identityDhKeyPair.publicKey),
          identitySigningPublicKey: encodeBase64(signingKeyPair.publicKey),
          deviceName: deviceName.trim() || describeBrowser(),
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

        if (!publishResult.success || !publishResult.deviceId) {
          throw new Error(
            publishResult.message || "Failed to publish key bundle.",
          );
        }

        await cryptoStore.saveDeviceId(String(publishResult.deviceId));
        if (passkey) {
          await trustStore.saveOwnPasskey(
            passkey.userId,
            passkey.certificate.passkeyPublicKey,
            passkey.firstDevice,
            passkey.ownDevices,
          );
        }
        toast.success("Device setup complete.");
        router.push("/dashboard");
      } catch (error) {
        showSetupError(error);
      }
    });
  };

  return (
    <div className="flex items-center justify-center min-h-screen bg-gray-100 p-4">
      <Card className="w-full max-w-md">
        <form onSubmit={handleSubmit}>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-2xl">
              <KeyRound className="w-6 h-6" />
              Secure Device Setup
            </CardTitle>
            <CardDescription>
              This device needs an identity key, signed pre-key, and one-time
              pre-keys before it can participate in Signal-style encrypted
              messaging.
            </CardDescription>
          </CardHeader>
          {hasPasskeys === true && (
            <CardContent className="space-y-2">
              <Button
                type="button"
                className="w-full"
                isLoading={
                  isPending || isPrompting || (!prepared && !loadFailed)
                }
                disabled={!prepared}
                onClick={handlePasskey}
              >
                {approved
                  ? "Retry"
                  : needsNewPasskey
                    ? "Create a passkey"
                    : "Set up with your passkey"}
              </Button>
              {loadFailed && (
                <p className="text-sm text-red-600" role="alert">
                  Couldn't load your account. Reload the page to retry.
                </p>
              )}
            </CardContent>
          )}
          {hasPasskeys === false && (
            <>
              <CardContent>
                <div className="space-y-2">
                  <Label htmlFor="device-name">Device Name</Label>
                  <Input
                    id="device-name"
                    name="device-name"
                    placeholder="e.g., My MacBook Pro, Personal Phone"
                    value={deviceName}
                    onChange={(e) => setDeviceName(e.target.value)}
                    required
                    disabled={isPending}
                  />
                </div>
              </CardContent>
              <CardFooter>
                <Button type="submit" className="w-full" isLoading={isPending}>
                  {isPending ? "Securing..." : "Save and Continue"}
                </Button>
              </CardFooter>
            </>
          )}
        </form>
      </Card>
    </div>
  );
}
