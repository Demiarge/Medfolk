import { NativeModule, requireNativeModule } from 'expo';

export type ServiceFound = {
  name: string;
  host: string;
  port: number;
  txt: Record<string, string>;
};

type Events = {
  onServiceFound: (event: ServiceFound) => void;
  onServiceLost: (event: { name: string }) => void;
  onConnection: (event: { id: number; host: string }) => void;
  onLine: (event: { id: number; line: string }) => void;
  onClose: (event: { id: number }) => void;
};

declare class MedfolkNetModule extends NativeModule<Events> {
  /** Listens on a free port; resolves with the port. */
  startServer(): Promise<number>;
  stopServer(): void;
  /** Resolves with a connection id. */
  connect(host: string, port: number, timeoutMs: number): Promise<number>;
  /** Sends one line (a newline is added). False if the connection is gone. */
  send(id: number, line: string): boolean;
  close(id: number): void;
  localIpAddress(): string | null;
  advertise(name: string, type: string, port: number, txt: Record<string, string>): Promise<string>;
  stopAdvertising(): void;
  startDiscovery(type: string): void;
  stopDiscovery(): void;
  /** Hex key in, hex digest out. */
  hmacSha256(keyHex: string, message: string): string;
  /** publicKey is base64 X.509 (P-256). */
  ecdhKeyPair(): { id: number; publicKey: string };
  /** Hex SHA-256 of the ECDH secret; the key pair is used up. */
  ecdhShared(id: number, peerPublicKey: string): string;
  forgetKeyPair(id: number): void;
  /** PBKDF2-HMAC-SHA256, 32-byte hex. */
  pbkdf2(password: string, saltHex: string, iterations: number): Promise<string>;
  /** Saves the widget snapshot and redraws any placed widgets. */
  updateWidget(json: string): void;
  widgetCount(): number;
  zipDirectory(sourceDir: string, destFile: string): Promise<void>;
  unzip(sourceFile: string, destDir: string): Promise<void>;
  /**
   * Seals the header JSON (compressed) and an optional file slice with AES-256-GCM and
   * POSTs it to a relay. Rejects only when the request itself fails.
   */
  relayUpload(
    url: string,
    mailbox: string,
    keyHex: string,
    header: string,
    filePath: string | null,
    offset: number,
    length: number,
  ): Promise<{ status: number; body: string }>;
  /**
   * GETs and opens a relay packet; its file part goes to bodyPath. header is null when
   * the status isn't 200 or the packet can't be opened.
   */
  relayDownload(
    url: string,
    mailbox: string,
    keyHex: string,
    bodyPath: string,
  ): Promise<{ status: number; header: string | null; bodyBytes: number }>;
  /** Writes the sources one after another into destFile. */
  joinFiles(sources: string[], destFile: string): Promise<void>;
  /** Renders each page of a PDF to a JPEG in destDir. */
  renderPdf(
    sourceFile: string,
    destDir: string,
    width: number,
  ): Promise<{ uri: string; width: number; height: number }[]>;
}

export default requireNativeModule<MedfolkNetModule>('MedfolkNet');
