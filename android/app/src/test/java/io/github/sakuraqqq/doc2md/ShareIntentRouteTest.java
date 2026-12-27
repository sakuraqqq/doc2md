package io.github.sakuraqqq.doc2md;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;
import org.junit.Test;

// 外部应用用 VIEW 交付文件：可转换类型进入批处理，纯文本与 Markdown 保持既有预览。
public class ShareIntentRouteTest {
    @Test public void convertibleTypesEnterConversion() {
        assertTrue(ShareIntent.openShouldConvert("application/pdf", null, "a.pdf"));
        assertTrue(ShareIntent.openShouldConvert(null, "application/pdf", "9e20_m.pdf"));
        assertTrue(ShareIntent.openShouldConvert("text/plain", "application/pdf", "9e20_m.pdf"));
        assertTrue(ShareIntent.openShouldConvert("application/pdf", "text/plain", "a.pdf"));
        assertTrue(ShareIntent.openShouldConvert("application/octet-stream", null, "x.docx"));
        assertTrue(ShareIntent.openShouldConvert("*/*", "application/octet-stream", "hash_m.pdf"));
        assertTrue(ShareIntent.openShouldConvert("*/*", null, "noext"));
        assertTrue(ShareIntent.openShouldConvert(null, "image/png", "a.png"));
        assertTrue(ShareIntent.openShouldConvert("text/html", null, "a.html"));
    }

    @Test public void textPreviewAndUnsupportedTypesStayOut() {
        assertFalse(ShareIntent.openShouldConvert("text/markdown", null, "a.md"));
        assertFalse(ShareIntent.openShouldConvert("text/plain", null, "a.txt"));
        assertFalse(ShareIntent.openShouldConvert("*/*", "text/markdown", "a.md"));
        assertFalse(ShareIntent.openShouldConvert("application/octet-stream", null, "notes.md"));
        assertFalse(ShareIntent.openShouldConvert("*/*", null, "a.markdown"));
        assertFalse(ShareIntent.openShouldConvert("application/zip", null, "a.zip"));
        assertFalse(ShareIntent.openShouldConvert("text/*", null, "a.log"));
    }
}
