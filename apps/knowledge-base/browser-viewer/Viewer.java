import com.sun.net.httpserver.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.security.MessageDigest;
import java.util.Base64;
import java.util.concurrent.Executors;
import java.util.regex.Pattern;

/** Serve only the Browser files from the pinned image. No graph client or credential handling. */
class Viewer {
    static final int PORT = 17475;
    static final String AUTHORITY = "127.0.0.1:" + PORT;

    static String contentPolicy(Path index) throws Exception {
        // Hash the vendor's inline bootstrap rather than allowing arbitrary inline scripts.
        var scripts = Pattern.compile("(?is)<script(?:\\s[^>]*)?>(.*?)</script>").matcher(Files.readString(index));
        var hashes = new StringBuilder();
        while (scripts.find()) {
            String text = scripts.group(1).replace("\r\n", "\n").replace('\r', '\n');
            if (!text.isBlank()) hashes.append(" 'sha256-").append(Base64.getEncoder().encodeToString(
                MessageDigest.getInstance("SHA-256").digest(text.getBytes(StandardCharsets.UTF_8)))).append("'");
        }
        return "default-src 'none'; script-src 'self'" + hashes + "; style-src 'self' 'unsafe-inline'; "
            + "img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' ws://127.0.0.1:17687; "
            + "worker-src 'self' blob:; manifest-src 'self'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'";
    }

    public static void main(String[] args) throws Exception {
        var root = Path.of("/tmp/site").toRealPath();
        var staticFiles = SimpleFileServer.createFileHandler(root);
        String policy = contentPolicy(root.resolve("browser/index.html"));
        var server = HttpServer.create(new InetSocketAddress(InetAddress.getByName("127.0.0.1"), PORT), 16);
        server.setExecutor(Executors.newFixedThreadPool(4));
        server.createContext("/", ex -> {
            try (ex) {
                var h = ex.getResponseHeaders();
                h.set("Content-Security-Policy", policy);
                h.set("Referrer-Policy", "no-referrer");
                h.set("X-Frame-Options", "DENY");
                h.set("X-Content-Type-Options", "nosniff");
                h.set("Cache-Control", "no-store");
                String uri = ex.getRequestURI().getRawPath();
                if (!AUTHORITY.equals(ex.getRequestHeaders().getFirst("Host"))) { ex.sendResponseHeaders(403,-1); return; }
                if (!ex.getRequestMethod().equals("GET") && !ex.getRequestMethod().equals("HEAD")) {
                    h.set("Allow", "GET, HEAD"); ex.sendResponseHeaders(405,-1); return;
                }
                if (uri.equals("/")) { h.set("Location", "/browser/"); ex.sendResponseHeaders(302,-1); return; }
                if (!uri.equals("/browser/") && !(uri.startsWith("/browser/") && !uri.contains("..")
                        && uri.matches("/[a-zA-Z0-9_./@+~-]+") && Files.isRegularFile(root.resolve(uri.substring(1))))) {
                    ex.sendResponseHeaders(404,-1); return;
                }
                staticFiles.handle(ex);
            }
        });
        server.start();
    }
}
