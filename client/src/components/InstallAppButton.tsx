import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { clsx } from "clsx";

interface DeferredInstallPrompt extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

export function InstallAppButton({ className = "" }: { className?: string }) {
  const [installPrompt, setInstallPrompt] = useState<DeferredInstallPrompt | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [isAndroid, setIsAndroid] = useState(false);
  const [isSafari, setIsSafari] = useState(false);
  const [isHelpOpen, setIsHelpOpen] = useState(false);

  useEffect(() => {
    const userAgent = navigator.userAgent;
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true;

    setIsInstalled(standalone);
    setIsIOS(
      /iPhone|iPad|iPod/i.test(userAgent) ||
        (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1),
    );
    setIsAndroid(/Android/i.test(userAgent));
    setIsSafari(
      /Safari/i.test(userAgent) &&
        !/(Chrome|Chromium|CriOS|FxiOS|Edg)/i.test(userAgent),
    );

    const handleBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as DeferredInstallPrompt);
    };
    const handleAppInstalled = () => {
      setIsInstalled(true);
      setInstallPrompt(null);
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
      window.removeEventListener("appinstalled", handleAppInstalled);
    };
  }, []);

  const canShowButton =
    !isInstalled && (Boolean(installPrompt) || isIOS || isAndroid || isSafari);
  if (!canShowButton) return null;

  const handleInstall = async () => {
    if (!installPrompt) {
      setIsHelpOpen(true);
      return;
    }

    try {
      await installPrompt.prompt();
      const choice = await installPrompt.userChoice;
      setInstallPrompt(null);
      if (choice.outcome === "accepted") setIsInstalled(true);
    } catch {
      setInstallPrompt(null);
      setIsHelpOpen(true);
    }
  };

  const instructions = isIOS
    ? "Dans Safari, touchez Partager, puis « Sur l’écran d’accueil » ou « Ajouter à l’écran d’accueil »."
    : isAndroid
      ? "Ouvrez le menu ⋮ de votre navigateur, puis choisissez « Installer l’application » ou « Ajouter à l’écran d’accueil »."
      : "Dans Safari, ouvrez le menu Fichier et choisissez « Ajouter au Dock ».";

  return (
    <>
      <button
        type="button"
        onClick={handleInstall}
        className={clsx(
          "items-center gap-2 border border-primary/50 text-primary transition-colors hover:bg-primary hover:text-primary-foreground",
          className,
        )}
        aria-label="Installer Damo Fama sur cet appareil"
        data-testid="button-install-app"
      >
        <Download size={15} aria-hidden="true" />
        <span>Installer l’app</span>
      </button>

      <Dialog open={isHelpOpen} onOpenChange={setIsHelpOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Installer Damo Fama</DialogTitle>
            <DialogDescription>
              Ajoutez le site à votre appareil pour le retrouver comme une application.
            </DialogDescription>
          </DialogHeader>
          <p className="text-sm leading-relaxed text-muted-foreground">{instructions}</p>
        </DialogContent>
      </Dialog>
    </>
  );
}
