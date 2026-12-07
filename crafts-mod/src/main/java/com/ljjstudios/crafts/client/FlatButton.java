package com.ljjstudios.crafts.client;

import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.gui.widget.ButtonWidget;
import net.minecraft.text.Text;

/** Botón plano oscuro con una línea naranja abajo. */
public class FlatButton extends ButtonWidget {
    public FlatButton(int x, int y, int width, int height, Text message, PressAction onPress) {
        super(x, y, width, height, message, onPress, DEFAULT_NARRATION_SUPPLIER);
    }

    @Override
    protected void renderWidget(DrawContext context, int mouseX, int mouseY, float delta) {
        int x = getX(), y = getY(), w = getWidth(), h = getHeight();
        boolean hover = isHovered() && active;
        context.fill(x, y, x + w, y + h, hover ? CraftsScreen.BUTTON_HOVER : CraftsScreen.BUTTON);
        context.drawBorder(x, y, w, h, CraftsScreen.BORDER);
        context.fill(x + 1, y + h - 2, x + w - 1, y + h - 1, hover ? CraftsScreen.ACCENT : CraftsScreen.ACCENT_DIM);
        int color = active ? CraftsScreen.TEXT : CraftsScreen.MUTED;
        context.drawCenteredTextWithShadow(MinecraftClient.getInstance().textRenderer, getMessage(), x + w / 2, y + (h - 8) / 2, color);
    }
}
