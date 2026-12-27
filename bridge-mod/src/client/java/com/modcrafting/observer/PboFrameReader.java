package com.modcrafting.observer;

import com.mojang.blaze3d.platform.GlStateManager;
import net.minecraft.client.gl.Framebuffer;
import org.lwjgl.opengl.GL11;
import org.lwjgl.opengl.GL12;
import org.lwjgl.opengl.GL15;
import org.lwjgl.opengl.GL21;
import org.lwjgl.opengl.GL30;

import java.nio.ByteBuffer;

/**
 * Double-buffered pixel-pack-buffer readback of the main framebuffer.
 *
 * <p>Frame N is queued asynchronously into PBO slot A with {@code glReadPixels};
 * the caller maps slot B (queued on frame N-1) on the next rendered frame and
 * copies it to the heap. Both operations run on the render thread; mapping an
 * older buffer avoids waiting for the GPU to finish the frame just submitted.
 * All GL state touched here (read framebuffer, pixel pack buffer, pack
 * alignment) is restored before returning.</p>
 */
public final class PboFrameReader implements AutoCloseable {
    private final int width;
    private final int height;
    private final int[] buffers = new int[2];
    private int nextSlot = 0;
    private boolean closed = false;

    public PboFrameReader(int width, int height) {
        if (width <= 0 || height <= 0) throw new IllegalArgumentException("无效的帧缓冲尺寸");
        this.width = width;
        this.height = height;
        long bytes = (long) width * (long) height * 4L;
        try {
            for (int i = 0; i < buffers.length; i++) {
                int id = GL15.glGenBuffers();
                if (id == 0) throw new IllegalStateException("glGenBuffers 返回 0");
                buffers[i] = id;
                GL15.glBindBuffer(GL21.GL_PIXEL_PACK_BUFFER, id);
                GL15.glBufferData(GL21.GL_PIXEL_PACK_BUFFER, bytes, GL15.GL_STREAM_READ);
            }
        } catch (Throwable error) {
            GL15.glBindBuffer(GL21.GL_PIXEL_PACK_BUFFER, 0);
            releaseSilently();
            throw error instanceof RuntimeException runtime ? runtime : new IllegalStateException("创建 PBO 失败", error);
        } finally {
            GL15.glBindBuffer(GL21.GL_PIXEL_PACK_BUFFER, 0);
        }
    }

    public int width() {
        return width;
    }

    public int height() {
        return height;
    }

    /** Issues the asynchronous readback for the current frame and returns the PBO slot holding it. */
    public int writeCurrentFrame(Framebuffer framebuffer) {
        if (closed) throw new IllegalStateException("PBO 读取器已关闭");
        int slot = nextSlot;
        nextSlot = 1 - nextSlot;
        int previousReadFramebuffer = GlStateManager._getInteger(GL30.GL_READ_FRAMEBUFFER_BINDING);
        int previousPackAlignment = GlStateManager._getInteger(GL11.GL_PACK_ALIGNMENT);
        GlStateManager._glBindFramebuffer(GL30.GL_READ_FRAMEBUFFER, framebuffer.fbo);
        GL15.glBindBuffer(GL21.GL_PIXEL_PACK_BUFFER, buffers[slot]);
        try {
            GL11.glPixelStorei(GL11.GL_PACK_ALIGNMENT, 1);
            GL11.glReadPixels(0, 0, width, height, GL12.GL_BGRA, GL11.GL_UNSIGNED_BYTE, 0L);
        } finally {
            GL11.glPixelStorei(GL11.GL_PACK_ALIGNMENT, previousPackAlignment);
            GL15.glBindBuffer(GL21.GL_PIXEL_PACK_BUFFER, 0);
            GlStateManager._glBindFramebuffer(GL30.GL_READ_FRAMEBUFFER, previousReadFramebuffer);
        }
        return slot;
    }

    /** Maps the given PBO slot, copies its pixels to a heap array (bottom-up BGRA) and unmaps it. */
    public byte[] readPixels(int slot) {
        if (closed) throw new IllegalStateException("PBO 读取器已关闭");
        GL15.glBindBuffer(GL21.GL_PIXEL_PACK_BUFFER, buffers[slot]);
        try {
            ByteBuffer mapped = GL15.glMapBuffer(GL21.GL_PIXEL_PACK_BUFFER, GL15.GL_READ_ONLY);
            if (mapped == null) throw new IllegalStateException("glMapBuffer 返回 null");
            try {
                int length = width * height * 4;
                byte[] pixels = new byte[length];
                mapped.get(pixels, 0, length);
                return pixels;
            } finally {
                GL15.glUnmapBuffer(GL21.GL_PIXEL_PACK_BUFFER);
            }
        } finally {
            GL15.glBindBuffer(GL21.GL_PIXEL_PACK_BUFFER, 0);
        }
    }

    @Override
    public void close() {
        if (closed) return;
        closed = true;
        releaseSilently();
    }

    private void releaseSilently() {
        for (int i = 0; i < buffers.length; i++) {
            int id = buffers[i];
            if (id != 0) {
                try {
                    GL15.glDeleteBuffers(id);
                } catch (Throwable ignored) {
                }
                buffers[i] = 0;
            }
        }
    }
}
