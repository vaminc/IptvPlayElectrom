package com.iptvelectrom.app;

import android.content.res.AssetManager;

import java.io.IOException;
import java.io.InputStream;

/** AssetSource do APK: os arquivos do WebPlayer ficam em assets/www. */
final class AndroidAssetSource implements LocalServer.AssetSource {
    private final AssetManager assets;

    AndroidAssetSource(AssetManager assets) {
        this.assets = assets;
    }

    @Override
    public InputStream open(String path) throws IOException {
        return assets.open("www/" + path);
    }
}
