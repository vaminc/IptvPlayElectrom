package com.iptvelectrom.app;

import android.util.Log;
import android.net.SSLCertificateSocketFactory;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.Inet4Address;
import java.net.Inet6Address;
import java.net.InetAddress;
import java.net.Socket;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.Map;
import javax.net.ssl.HostnameVerifier;
import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SNIHostName;
import javax.net.ssl.SSLParameters;
import javax.net.ssl.SSLSession;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.SSLSocketFactory;

/** Cliente HTTP mínimo, compartilhado pelo backend VeloTv e pelo proxy. */
final class Http {
    private Http() {}

    static final int MAX_REDIRECTS = 5;

    static final class Response implements java.io.Closeable {
        final HttpURLConnection connection;
        final int status;
        String url;
        final InputStream body;

        Response(HttpURLConnection connection, int status, String url, InputStream body) {
            this.connection = connection;
            this.status = status;
            this.url = url;
            this.body = body;
        }

        String header(String name) {
            return connection.getHeaderField(name);
        }

        @Override
        public void close() {
            try {
                body.close();
            } catch (IOException ignored) {
            }
            connection.disconnect();
        }
    }

    /**
     * Abre uma requisição seguindo redirecionamentos manualmente. O corpo é lido em
     * streaming; quem chama deve fechar o Response.
     */
    static Response open(String method, String urlString, Map<String, String> headers, byte[] body,
                         int connectTimeoutMs, int readTimeoutMs) throws IOException {
        String currentUrl = urlString.replace(" ", "%20");
        String currentMethod = method;
        byte[] currentBody = body;

        for (int redirects = 0; ; redirects++) {
            if (redirects > MAX_REDIRECTS) {
                throw new IOException("Muitos redirecionamentos.");
            }
            URL url = new URL(currentUrl);
            Response response = connect(url, currentMethod, headers, currentBody,
                connectTimeoutMs, readTimeoutMs);
            if (isRedirect(response.status)) {
                String location = response.header("Location");
                if (location != null && !location.isEmpty()) {
                    URL next = new URL(url, location);
                    boolean keepMethod = response.status == 307 || response.status == 308;
                    response.close();
                    if (!keepMethod && !"GET".equals(currentMethod) && !"HEAD".equals(currentMethod)) {
                        currentMethod = "GET";
                        currentBody = null;
                    }
                    currentUrl = next.toString();
                    continue;
                }
            }
            return response;
        }
    }

    private static boolean isRedirect(int status) {
        return status == 301 || status == 302 || status == 303 || status == 307 || status == 308;
    }

    /**
     * Em redes com IPv6 quebrado o Android tenta cada IPv6 antes de cair no IPv4,
     * gastando o timeout de conexão em cada endereço. Quando o host oferece os dois
     * protocolos, tenta primeiro o IPv4 (que é o caminho normal da maioria das redes)
     * e só então repete a requisição pelo hostname original. O TLS continua sendo
     * verificado contra o domínio original.
     */
    private static Response connect(URL url, String method, Map<String, String> headers, byte[] body,
                                    int connectTimeoutMs, int readTimeoutMs) throws IOException {
        String host = url.getHost();
        String ipv4 = firstIpv4Address(host);
        if (ipv4 != null) {
            try {
                StringBuilder rewritten = new StringBuilder();
                rewritten.append(url.getProtocol()).append("://");
                if (url.getUserInfo() != null) {
                    rewritten.append(url.getUserInfo()).append('@');
                }
                rewritten.append(ipv4);
                if (url.getPort() != -1) {
                    rewritten.append(':').append(url.getPort());
                }
                rewritten.append(url.getFile());
                if (url.getRef() != null) {
                    rewritten.append('#').append(url.getRef());
                }
                URL ipUrl = new URL(rewritten.toString());
                Response response = connectOnce(ipUrl, host, url.getPort(), method, headers, body,
                    connectTimeoutMs, readTimeoutMs);
                response.url = url.toString();
                return response;
            } catch (IOException ipv4Error) {
                Log.w("IPTVElectromHttp", "IPv4 falhou para " + host + ": " + ipv4Error + "; usando hostname.");
                try {
                    return connectOnce(url, null, url.getPort(), method, headers, body,
                        connectTimeoutMs, readTimeoutMs);
                } catch (IOException fallbackError) {
                    fallbackError.addSuppressed(ipv4Error);
                    throw fallbackError;
                }
            }
        }
        return connectOnce(url, null, url.getPort(), method, headers, body, connectTimeoutMs, readTimeoutMs);
    }

    /** Retorna um IPv4 quando o hostname também tem IPv6 (dual-stack). */
    private static String firstIpv4Address(String host) {
        if (host == null || host.isEmpty() || host.indexOf(':') >= 0
            || host.matches("\\d{1,3}(\\.\\d{1,3}){3}")) {
            return null;
        }
        try {
            InetAddress[] addresses = InetAddress.getAllByName(host);
            boolean hasIpv6 = false;
            String ipv4 = null;
            for (InetAddress address : addresses) {
                if (address instanceof Inet6Address) {
                    hasIpv6 = true;
                } else if (address instanceof Inet4Address && ipv4 == null) {
                    ipv4 = address.getHostAddress();
                }
            }
            return hasIpv6 ? ipv4 : null;
        } catch (IOException ignored) {
            return null;
        }
    }

    private static Response connectOnce(URL url, String originalHost, int originalPort, String method,
                                        Map<String, String> headers, byte[] body,
                                        int connectTimeoutMs, int readTimeoutMs) throws IOException {
        HttpURLConnection connection = (HttpURLConnection) url.openConnection();
        connection.setInstanceFollowRedirects(false);
        connection.setConnectTimeout(connectTimeoutMs);
        connection.setReadTimeout(readTimeoutMs);
        connection.setUseCaches(false);
        connection.setRequestMethod(method);
        connection.setRequestProperty("Accept-Encoding", "identity");
        if (headers != null) {
            for (Map.Entry<String, String> entry : headers.entrySet()) {
                connection.setRequestProperty(entry.getKey(), entry.getValue());
            }
        }
        if (originalHost != null) {
            String hostHeader = originalHost;
            if (originalPort != -1 && originalPort != defaultPort(url.getProtocol())) {
                hostHeader += ":" + originalPort;
            }
            connection.setRequestProperty("Host", hostHeader);
            if (connection instanceof HttpsURLConnection) {
                HttpsURLConnection https = (HttpsURLConnection) connection;
                SSLSocketFactory delegate = https.getSSLSocketFactory();
                if (delegate == null) {
                    delegate = (SSLSocketFactory) SSLSocketFactory.getDefault();
                }
                https.setSSLSocketFactory(new SniSocketFactory(delegate, originalHost));
                https.setHostnameVerifier(new OriginalHostVerifier(originalHost));
            }
        }

        if (!"GET".equals(method) && !"HEAD".equals(method)) {
            connection.setDoOutput(true);
            if (body == null) {
                connection.setFixedLengthStreamingMode(0);
                connection.getOutputStream().close();
            } else {
                connection.setFixedLengthStreamingMode(body.length);
                OutputStream out = connection.getOutputStream();
                out.write(body);
                out.close();
            }
        }

        int code;
        try {
            code = connection.getResponseCode();
        } catch (IOException error) {
            connection.disconnect();
            throw error;
        }

        InputStream input;
        if ("HEAD".equals(method)) {
            input = new ByteArrayInputStream(new byte[0]);
        } else {
            input = code >= 400 ? connection.getErrorStream() : connection.getInputStream();
            if (input == null) {
                input = connection.getErrorStream();
            }
            if (input == null) {
                input = new ByteArrayInputStream(new byte[0]);
            }
        }
        return new Response(connection, code, url.toString(), input);
    }

    private static int defaultPort(String protocol) {
        if ("https".equalsIgnoreCase(protocol)) {
            return 443;
        }
        if ("http".equalsIgnoreCase(protocol)) {
            return 80;
        }
        return -1;
    }

    /** Verifica o certificado contra o domínio original, não contra o IP conectado. */
    private static final class OriginalHostVerifier implements HostnameVerifier {
        private final String expectedHost;

        OriginalHostVerifier(String expectedHost) {
            this.expectedHost = expectedHost;
        }

        @Override
        public boolean verify(String hostname, SSLSession session) {
            return HttpsURLConnection.getDefaultHostnameVerifier().verify(expectedHost, session);
        }
    }

    /** Mantém o SNI com o domínio original ao conectar pelo IP literal. */
    private static final class SniSocketFactory extends SSLSocketFactory {
        private final SSLSocketFactory delegate;
        private final String serverName;

        SniSocketFactory(SSLSocketFactory delegate, String serverName) {
            this.delegate = delegate;
            this.serverName = serverName;
        }

        private Socket configure(Socket socket) {
            if (socket instanceof SSLSocket) {
                SSLSocket ssl = (SSLSocket) socket;
                try {
                    SSLParameters parameters = ssl.getSSLParameters();
                    parameters.setServerNames(Collections.singletonList(new SNIHostName(serverName)));
                    ssl.setSSLParameters(parameters);
                } catch (IllegalArgumentException ignored) {
                    // Hostnames inválidos para SNI são tratados pelo verificador padrão.
                }
            }
            return socket;
        }

        @Override
        public String[] getDefaultCipherSuites() {
            return delegate.getDefaultCipherSuites();
        }

        @Override
        public String[] getSupportedCipherSuites() {
            return delegate.getSupportedCipherSuites();
        }

        @Override
        public Socket createSocket() throws IOException {
            return configure(delegate.createSocket());
        }

        @Override
        public Socket createSocket(Socket socket, String host, int port, boolean autoClose) throws IOException {
            InetAddress address = socket.getInetAddress();
            if (autoClose) {
                socket.close();
            }
            SSLCertificateSocketFactory certificateFactory =
                (SSLCertificateSocketFactory) SSLCertificateSocketFactory.getDefault(0);
            SSLSocket ssl = (SSLSocket) certificateFactory.createSocket(address, port);
            certificateFactory.setHostname(ssl, serverName);
            // O HttpsURLConnection pode redefinir o SNI para o IP literal; concluir
            // o handshake aqui garante que ele use o domínio original.
            ssl.startHandshake();
            return ssl;
        }

        @Override
        public Socket createSocket(String host, int port) throws IOException {
            return configure(delegate.createSocket(host, port));
        }

        @Override
        public Socket createSocket(String host, int port, InetAddress localHost, int localPort) throws IOException {
            return configure(delegate.createSocket(host, port, localHost, localPort));
        }

        @Override
        public Socket createSocket(InetAddress host, int port) throws IOException {
            return configure(delegate.createSocket(host, port));
        }

        @Override
        public Socket createSocket(InetAddress address, int port, InetAddress localAddress, int localPort)
            throws IOException {
            return configure(delegate.createSocket(address, port, localAddress, localPort));
        }
    }

    static String readText(InputStream input, int maxBytes) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buffer = new byte[16384];
        int total = 0;
        int read;
        while ((read = input.read(buffer)) != -1) {
            total += read;
            if (total > maxBytes) {
                throw new IOException("Resposta muito grande.");
            }
            out.write(buffer, 0, read);
        }
        return new String(out.toByteArray(), StandardCharsets.UTF_8);
    }
}
