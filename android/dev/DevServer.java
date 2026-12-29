package com.iptvelectrom.app;

import java.io.File;

/**
 * Harness de desenvolvimento: sobe o mesmo backend/servidor usados no APK lendo
 * o build do WebPlayer de uma pasta. Não vai para o APK.
 *
 * Uso: java -cp classes:json.jar com.iptvelectrom.app.DevServer <webDir> <cacheDir> [porta] [cookie]
 */
public final class DevServer {
    private DevServer() {}

    public static void main(String[] args) throws Exception {
        File web = new File(args.length > 0 ? args[0] : "../WebPlayer/dist");
        File cache = new File(args.length > 1 ? args[1] : System.getProperty("java.io.tmpdir") + "/iptv-electrom-dev-cache");
        int port = args.length > 2 ? Integer.parseInt(args[2]) : 39080;
        String cookie = args.length > 3 && !args[3].isEmpty() ? args[3] : null;
        cache.mkdirs();
        VeloService velo = new VeloService(cache);
        LocalServer server = new LocalServer(new FileAssetSource(web), velo, cookie);
        int actual = server.start(port);
        Runtime.getRuntime().addShutdownHook(new Thread(server::stop, "dev-server-stop"));
        System.out.println("READY http://127.0.0.1:" + actual + "/");
        System.out.flush();
        Thread.currentThread().join();
    }
}
