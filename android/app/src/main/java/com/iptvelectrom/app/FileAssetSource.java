package com.iptvelectrom.app;

import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;

/** AssetSource para o harness JVM: lê o build do WebPlayer a partir de uma pasta. */
final class FileAssetSource implements LocalServer.AssetSource {
    private final File root;

    FileAssetSource(File root) {
        this.root = root;
    }

    @Override
    public InputStream open(String path) throws IOException {
        File file = new File(root, path);
        File canonical = file.getCanonicalFile();
        File rootCanonical = root.getCanonicalFile();
        String rootPath = rootCanonical.getPath();
        if (!canonical.getPath().equals(rootPath)
            && !canonical.getPath().startsWith(rootPath + File.separator)) {
            throw new IOException("Caminho fora da pasta web.");
        }
        if (!canonical.isFile()) {
            throw new IOException("Arquivo não encontrado.");
        }
        return new FileInputStream(canonical);
    }
}
