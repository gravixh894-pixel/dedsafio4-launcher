package com.ljjstudios.crafts.client;

import com.ljjstudios.crafts.net.CraftsNet.Entry;
import com.ljjstudios.crafts.net.CraftsNet.TogglePayload;
import net.fabricmc.fabric.api.client.networking.v1.ClientPlayNetworking;
import net.fabricmc.loader.api.FabricLoader;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.gui.screen.Screen;
import net.minecraft.client.gui.widget.TextFieldWidget;
import net.minecraft.client.sound.PositionedSoundInstance;
import net.minecraft.item.Item;
import net.minecraft.item.ItemStack;
import net.minecraft.item.Items;
import net.minecraft.registry.Registries;
import net.minecraft.sound.SoundEvents;
import net.minecraft.text.Text;
import net.minecraft.util.Formatting;
import net.minecraft.util.Identifier;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * Pantalla de /crafts: recetas agrupadas por mod, con buscador y filtro.
 * Click en un mod: abre o cierra su lista. Click en una receta: la activa o
 * la desactiva. El botón de la derecha de cada mod lo activa o desactiva
 * completo.
 */
public class CraftsScreen extends Screen {
    // Colores (ARGB)
    static final int PANEL = 0xF2101014;
    static final int BORDER = 0xFF2B2B33;
    static final int ACCENT = 0xFFFF8A1F;
    static final int ACCENT_DIM = 0xFF8A4A12;
    static final int ROW = 0xFF1A1A20;
    static final int ROW_HOVER = 0xFF24242C;
    static final int BUTTON = 0xFF1E1E25;
    static final int BUTTON_HOVER = 0xFF2A2A33;
    static final int TEXT = 0xFFEDEDED;
    static final int MUTED = 0xFF8C8C96;
    static final int GREEN = 0xFF2F9E55;
    static final int RED = 0xFFB33A3A;
    static final int YELLOW = 0xFFC9A227;

    private static final int HEADER_H = 22;
    private static final int ROW_H = 24;
    private static final String[] FILTERS = {"Todas las recetas", "Solo desactivadas", "Solo activadas"};

    private record Row(String mod, Entry entry) {}

    private final Map<String, List<Entry>> byMod = new LinkedHashMap<>();
    private final Map<Identifier, ItemStack> icons = new HashMap<>();
    private final Map<Identifier, String> names = new HashMap<>();
    private final Set<Identifier> disabled = new HashSet<>();
    private final Set<String> expanded = new HashSet<>();
    private final List<Row> rows = new ArrayList<>();

    private String query = "";
    private int filter;
    private int scroll;

    private int left, top, right, bottom, listTop, listBottom;
    private TextFieldWidget search;
    private FlatButton filterButton;

    public CraftsScreen(List<Entry> entries) {
        super(Text.literal("LJJ Crafts"));
        Map<String, List<Entry>> grouped = new HashMap<>();
        for (Entry e : entries) {
            grouped.computeIfAbsent(e.id().getNamespace(), k -> new ArrayList<>()).add(e);
            if (e.disabled()) disabled.add(e.id());
            Item item = Registries.ITEM.get(e.item());
            ItemStack stack = item == Items.AIR ? new ItemStack(Items.PAPER) : new ItemStack(item);
            icons.put(e.id(), stack);
            names.put(e.id(), item == Items.AIR ? e.id().getPath() : stack.getName().getString());
        }
        List<String> mods = new ArrayList<>(grouped.keySet());
        // Primero los mods externos (por nombre) y al final Minecraft.
        mods.sort(Comparator.comparing((String ns) -> ns.equals("minecraft"))
                .thenComparing(CraftsScreen::modName, String.CASE_INSENSITIVE_ORDER));
        for (String ns : mods) {
            List<Entry> list = grouped.get(ns);
            list.sort(Comparator.comparing((Entry e) -> names.get(e.id()), String.CASE_INSENSITIVE_ORDER));
            byMod.put(ns, list);
        }
    }

    // ---------- Armado ----------

    @Override
    protected void init() {
        int w = Math.min(width - 16, 460);
        int h = Math.min(height - 16, 320);
        left = (width - w) / 2;
        top = (height - h) / 2;
        right = left + w;
        bottom = top + h;
        listTop = top + 70;
        listBottom = bottom - 30;

        search = new TextFieldWidget(textRenderer, left + 10, top + 44, w - 20 - 116, 18, Text.literal("Buscar"));
        search.setPlaceholder(Text.literal("Buscar receta, item o mod…").formatted(Formatting.DARK_GRAY));
        search.setMaxLength(64);
        search.setText(query);
        search.setChangedListener(text -> {
            query = text;
            scroll = 0;
            rebuild();
        });
        addDrawableChild(search);

        filterButton = addDrawableChild(new FlatButton(right - 10 - 110, top + 44, 110, 18, Text.literal(FILTERS[filter]), b -> {
            filter = (filter + 1) % FILTERS.length;
            b.setMessage(Text.literal(FILTERS[filter]));
            scroll = 0;
            rebuild();
        }));

        addDrawableChild(new FlatButton(left + 10, bottom - 24, 70, 18, Text.literal("Cerrar"), b -> close()));
        addDrawableChild(new FlatButton(right - 10 - 44, bottom - 24, 20, 18, Text.literal("<"), b -> scrollBy(-(listBottom - listTop))));
        addDrawableChild(new FlatButton(right - 10 - 20, bottom - 24, 20, 18, Text.literal(">"), b -> scrollBy(listBottom - listTop)));

        rebuild();
    }

    private void rebuild() {
        rows.clear();
        String q = query.toLowerCase(Locale.ROOT).trim();
        boolean searching = !q.isEmpty();
        boolean expandAll = searching || filter != 0;
        for (Map.Entry<String, List<Entry>> group : byMod.entrySet()) {
            String ns = group.getKey();
            boolean modMatch = searching && (ns.contains(q) || modName(ns).toLowerCase(Locale.ROOT).contains(q));
            List<Entry> shown = new ArrayList<>();
            for (Entry e : group.getValue()) {
                boolean off = disabled.contains(e.id());
                if (filter == 1 && !off) continue;
                if (filter == 2 && off) continue;
                if (searching && !modMatch && !e.id().toString().contains(q)
                        && !names.get(e.id()).toLowerCase(Locale.ROOT).contains(q)) continue;
                shown.add(e);
            }
            if (shown.isEmpty()) continue;
            rows.add(new Row(ns, null));
            if (expandAll || expanded.contains(ns)) {
                for (Entry e : shown) rows.add(new Row(ns, e));
            }
        }
        scrollBy(0);
    }

    public void applyState(List<Identifier> ids) {
        disabled.clear();
        disabled.addAll(ids);
        rebuild();
    }

    // ---------- Dibujo ----------

    @Override
    public void renderBackground(DrawContext ctx, int mouseX, int mouseY, float delta) {
        super.renderBackground(ctx, mouseX, mouseY, delta);
        ctx.fill(left, top, right, bottom, PANEL);
        ctx.drawBorder(left, top, right - left, bottom - top, BORDER);
        ctx.fill(left, top, right, top + 2, ACCENT);

        // Título
        String title = "LJJ CRAFTS";
        ctx.getMatrices().push();
        ctx.getMatrices().translate((left + right) / 2f, top + 9, 0);
        ctx.getMatrices().scale(1.6f, 1.6f, 1f);
        ctx.drawText(textRenderer, title, -textRenderer.getWidth(title) / 2, 0, ACCENT, true);
        ctx.getMatrices().pop();

        String sub = "Activa o desactiva crafteos · " + disabled.size() + " desactivadas";
        ctx.drawText(textRenderer, sub, (left + right - textRenderer.getWidth(sub)) / 2, top + 26, MUTED, false);
        int lineW = (right - left) / 2;
        ctx.fill((left + right - lineW) / 2, top + 37, (left + right + lineW) / 2, top + 38, ACCENT_DIM);

        // Fondo de la lista
        ctx.fill(left + 8, listTop - 2, right - 8, listBottom + 2, 0xFF0C0C0F);
    }

    @Override
    public void render(DrawContext ctx, int mouseX, int mouseY, float delta) {
        super.render(ctx, mouseX, mouseY, delta);

        int l = left + 10, r = right - 14;
        ctx.enableScissor(left + 8, listTop, right - 8, listBottom);
        int y = listTop - scroll;
        int firstShown = -1, lastShown = -1, recipeIndex = 0, recipeTotal = 0;
        for (Row row : rows) {
            int h = row.entry() == null ? HEADER_H : ROW_H;
            if (row.entry() != null) recipeTotal++;
            if (y + h > listTop && y < listBottom) {
                boolean hover = mouseX >= l && mouseX < r && mouseY >= Math.max(y, listTop) && mouseY < Math.min(y + h, listBottom);
                if (row.entry() == null) drawHeader(ctx, row.mod(), l, r, y, hover);
                else {
                    drawRecipe(ctx, row.entry(), l, r, y, hover);
                    if (firstShown < 0) firstShown = recipeIndex;
                    lastShown = recipeIndex;
                }
            }
            if (row.entry() != null) recipeIndex++;
            y += h;
        }
        ctx.disableScissor();

        if (rows.isEmpty()) {
            String none = "No hay recetas que coincidan.";
            ctx.drawText(textRenderer, none, (left + right - textRenderer.getWidth(none)) / 2, (listTop + listBottom) / 2 - 4, MUTED, false);
        }

        // Barra de desplazamiento
        int total = contentHeight(), view = listBottom - listTop;
        if (total > view) {
            int barH = Math.max(16, view * view / total);
            int barY = listTop + (view - barH) * scroll / (total - view);
            ctx.fill(right - 12, listTop, right - 10, listBottom, 0xFF1A1A20);
            ctx.fill(right - 12, barY, right - 10, barY + barH, ACCENT_DIM);
        }

        // Pie
        String info = recipeTotal == 0
                ? byMod.size() + " mods · haz click en un mod para ver sus recetas"
                : (firstShown + 1) + "–" + (lastShown + 1) + " de " + recipeTotal + " · rueda para desplazar";
        ctx.drawText(textRenderer, info, left + 88, bottom - 19, MUTED, false);
    }

    private void drawHeader(DrawContext ctx, String ns, int l, int r, int y, boolean hover) {
        List<Entry> list = byMod.get(ns);
        int off = 0;
        for (Entry e : list) if (disabled.contains(e.id())) off++;
        int stateColor = off == 0 ? GREEN : off == list.size() ? RED : YELLOW;

        if (hover) ctx.fill(l, y + 1, r, y + HEADER_H - 1, 0x22FFFFFF);
        boolean open = expanded.contains(ns) || !query.isBlank() || filter != 0;
        ctx.drawText(textRenderer, open ? "▼" : "▶", l + 2, y + 7, MUTED, false);
        ctx.drawItem(icons.get(list.get(0).id()), l + 12, y + 3);

        String name = modName(ns).toUpperCase(Locale.ROOT);
        ctx.drawText(textRenderer, name, l + 32, y + 7, ACCENT, true);

        // Botón del mod a la derecha
        String chip = off > 0 ? "Activar todo" : "Desactivar todo";
        int cw = textRenderer.getWidth(chip) + 10;
        int cx = r - cw;
        ctx.fill(cx, y + 4, r, y + HEADER_H - 4, off > 0 ? GREEN : RED);
        ctx.drawText(textRenderer, chip, cx + 5, y + 7, TEXT, false);

        String count = (list.size() - off) + "/" + list.size() + " activas";
        int countX = cx - 8 - textRenderer.getWidth(count);
        ctx.drawText(textRenderer, count, countX, y + 7, stateColor, false);

        int lineStart = l + 36 + textRenderer.getWidth(name);
        if (countX - 6 > lineStart) ctx.fill(lineStart, y + 11, countX - 6, y + 12, ACCENT_DIM);
    }

    private void drawRecipe(DrawContext ctx, Entry e, int l, int r, int y, boolean hover) {
        boolean off = disabled.contains(e.id());
        ctx.fill(l + 4, y, r, y + ROW_H - 2, hover ? ROW_HOVER : ROW);
        ctx.fill(l + 4, y, l + 6, y + ROW_H - 2, off ? RED : GREEN);
        ctx.drawItem(icons.get(e.id()), l + 10, y + 3);

        String badge = off ? "Desactivada" : "Activada";
        int bw = textRenderer.getWidth(badge) + 10;
        int bx = r - 6 - bw;
        int textMax = bx - (l + 32) - 6;
        ctx.drawText(textRenderer, textRenderer.trimToWidth(names.get(e.id()), textMax), l + 32, y + 3, off ? MUTED : TEXT, false);
        ctx.drawText(textRenderer, textRenderer.trimToWidth(e.id() + " · " + typeName(e.type()), textMax), l + 32, y + 13, 0xFF6A6A74, false);

        ctx.fill(bx, y + 5, bx + bw, y + 17, off ? RED : GREEN);
        ctx.drawText(textRenderer, badge, bx + 5, y + 7, TEXT, false);
    }

    // ---------- Clicks y rueda ----------

    @Override
    public boolean mouseClicked(double mouseX, double mouseY, int button) {
        if (super.mouseClicked(mouseX, mouseY, button)) return true;
        int l = left + 10, r = right - 14;
        if (button != 0 || mouseX < l || mouseX >= r || mouseY < listTop || mouseY >= listBottom) return false;
        int y = listTop - scroll;
        for (Row row : rows) {
            int h = row.entry() == null ? HEADER_H : ROW_H;
            if (mouseY >= y && mouseY < y + h) {
                if (row.entry() == null) clickHeader(row.mod(), mouseX, r);
                else toggleRecipe(row.entry());
                return true;
            }
            y += h;
        }
        return false;
    }

    private void clickHeader(String ns, double mouseX, int r) {
        List<Entry> list = byMod.get(ns);
        boolean anyOff = false;
        for (Entry e : list) if (disabled.contains(e.id())) { anyOff = true; break; }
        int cw = textRenderer.getWidth(anyOff ? "Activar todo" : "Desactivar todo") + 10;
        if (mouseX >= r - cw) {
            // Botón del mod: activa o desactiva todo
            for (Entry e : list) {
                if (anyOff) disabled.remove(e.id());
                else disabled.add(e.id());
            }
            ClientPlayNetworking.send(new TogglePayload(true, ns, anyOff));
        } else if (!expanded.remove(ns)) {
            expanded.add(ns);
        }
        click();
        rebuild();
    }

    private void toggleRecipe(Entry e) {
        boolean off = disabled.contains(e.id());
        if (off) disabled.remove(e.id());
        else disabled.add(e.id());
        ClientPlayNetworking.send(new TogglePayload(false, e.id().toString(), off));
        click();
        rebuild();
    }

    @Override
    public boolean mouseScrolled(double mouseX, double mouseY, double horizontalAmount, double verticalAmount) {
        scrollBy((int) (-verticalAmount * ROW_H * 2));
        return true;
    }

    private void scrollBy(int amount) {
        int max = Math.max(0, contentHeight() - (listBottom - listTop));
        scroll = Math.max(0, Math.min(max, scroll + amount));
    }

    private int contentHeight() {
        int h = 0;
        for (Row row : rows) h += row.entry() == null ? HEADER_H : ROW_H;
        return h;
    }

    private void click() {
        if (client != null) client.getSoundManager().play(PositionedSoundInstance.master(SoundEvents.UI_BUTTON_CLICK, 1.0f));
    }

    @Override
    public boolean shouldPause() {
        return false;
    }

    // ---------- Textos ----------

    private static String modName(String ns) {
        if (ns.equals("minecraft")) return "Minecraft";
        return FabricLoader.getInstance().getModContainer(ns)
                .map(c -> c.getMetadata().getName())
                .orElse(ns);
    }

    private static String typeName(Identifier type) {
        return switch (type.toString()) {
            case "minecraft:crafting" -> "Mesa de crafteo";
            case "minecraft:smelting" -> "Horno";
            case "minecraft:blasting" -> "Alto horno";
            case "minecraft:smoking" -> "Ahumador";
            case "minecraft:campfire_cooking" -> "Fogata";
            case "minecraft:stonecutting" -> "Cortapiedras";
            case "minecraft:smithing" -> "Herrería";
            default -> type.toString();
        };
    }
}
