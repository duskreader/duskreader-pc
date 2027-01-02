/*
 * Copyright (C) Contributors to the Duskreader project
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

package suwayomi.tachidesk.duskreader

// Adapted from Duskreader for Android (eu.kanade.presentation.manga.components.SeriesGallery).

import io.javalin.websocket.WsContext
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import org.cef.CefClient
import org.cef.browser.CefBrowser
import org.cef.browser.CefFrame
import org.cef.handler.CefRequestHandlerAdapter
import org.cef.handler.CefResourceRequestHandler
import org.cef.handler.CefResourceRequestHandlerAdapter
import org.cef.misc.BoolRef
import org.cef.network.CefRequest
import suwayomi.tachidesk.global.impl.WebView
import suwayomi.tachidesk.server.ApplicationDirs
import suwayomi.tachidesk.server.util.Platform
import uy.kohesive.injekt.Injekt
import uy.kohesive.injekt.api.get
import java.io.File

/** What a page of the gallery may load. */
class PornhwaDbGalleryRules(
    private val adHosts: AdHosts,
    private val websiteUrl: () -> String = PornhwaDbConfig::baseUrl,
) {
    /** Clicks on ads would otherwise replace the gallery. */
    fun isOpenedHere(url: String): Boolean {
        if (url.startsWith("about:")) return true
        return host(url) != null && host(url) == host(websiteUrl())
    }

    fun isAd(url: String): Boolean = host(url)?.let { it in adHosts } == true

    private fun host(url: String): String? = url.toHttpUrlOrNull()?.host
}

/**
 * The gallery page of a series in Suwayomi's web view, since the API doesn't have the images and the website doesn't let
 * other pages embed it. It can only open the PornhwaDB website, and doesn't load ads unless the user allows them.
 */
class PornhwaDbGallery private constructor(
    private val rules: PornhwaDbGalleryRules,
) {
    private val adBlocker =
        object : CefResourceRequestHandlerAdapter() {
            override fun onBeforeResourceLoad(
                browser: CefBrowser?,
                frame: CefFrame?,
                request: CefRequest,
            ): Boolean = rules.isAd(request.url)
        }

    private val requestHandler =
        object : CefRequestHandlerAdapter() {
            override fun onBeforeBrowse(
                browser: CefBrowser?,
                frame: CefFrame?,
                request: CefRequest,
                userGesture: Boolean,
                isRedirect: Boolean,
            ): Boolean = frame?.isMain == true && !rules.isOpenedHere(request.url)

            override fun getResourceRequestHandler(
                browser: CefBrowser?,
                frame: CefFrame?,
                request: CefRequest?,
                isNavigation: Boolean,
                isDownload: Boolean,
                requestInitiator: String?,
                disableDefaultHandling: BoolRef?,
            ): CefResourceRequestHandler = adBlocker
        }

    /** The browser turns the mouse wheel around on Windows, which Suwayomi's web view has a checkbox for. */
    fun fixScrolling(event: WebView.JsEventMessage): WebView.JsEventMessage =
        if (Platform.current.os.isWindows) event.copy(deltaY = event.deltaY?.unaryMinus()) else event

    fun onLoadEnd(frame: CefFrame) {
        if (frame.isMain) frame.executeJavaScript(SHOW_IMAGES, frame.url, 0)
    }

    companion object {
        private const val VIEW = "gallery"

        /**
         * Skips the header of the page, which repeats what the series page already shows. The message tells the web
         * interface that the page can be shown.
         */
        private const val SHOW_IMAGES = """
            (() => {
                const show = (attempts) => {
                    const images = document.querySelector('main a[href="' + location.pathname + '"]');
                    const isLoaded = images && document.readyState === 'complete';
                    if (isLoaded) images.scrollIntoView();
                    if (isLoaded || attempts === 0) console.info('duskreader-gallery-ready');
                    else setTimeout(() => show(attempts - 1), 250);
                };
                show(20);
            })()
        """

        private val adHostStore by lazy {
            AdHostStore(File(Injekt.get<ApplicationDirs>().cacheDir, "duskreader-ad-hosts.txt"))
        }

        /** Limits [client] to the gallery when the web view was opened for it, otherwise does nothing. */
        fun attach(
            ctx: WsContext,
            client: CefClient,
        ): PornhwaDbGallery? {
            if (ctx.queryParam("pornhwadb") != VIEW) return null
            val adHosts = if (ctx.queryParam("ads") == "true") AdHosts(emptySet()) else adHostStore.get()
            return PornhwaDbGallery(PornhwaDbGalleryRules(adHosts)).also { client.addRequestHandler(it.requestHandler) }
        }
    }
}
