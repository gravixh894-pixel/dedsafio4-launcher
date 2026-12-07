package com.ljjstudios.crafts;

import net.fabricmc.loader.api.FabricLoader;
import net.minecraft.component.DataComponentTypes;
import net.minecraft.component.type.AttributeModifiersComponent;
import net.minecraft.component.type.LoreComponent;
import net.minecraft.entity.player.PlayerEntity;
import net.minecraft.entity.player.PlayerInventory;
import net.minecraft.inventory.SimpleInventory;
import net.minecraft.item.ItemStack;
import net.minecraft.item.Items;
import net.minecraft.recipe.RecipeEntry;
import net.minecraft.registry.Registries;
import net.minecraft.screen.GenericContainerScreenHandler;
import net.minecraft.screen.ScreenHandlerType;
import net.minecraft.screen.SimpleNamedScreenHandlerFactory;
import net.minecraft.screen.slot.SlotActionType;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.network.ServerPlayerEntity;
import net.minecraft.text.MutableText;
import net.minecraft.text.Text;
import net.minecraft.util.Formatting;
import net.minecraft.util.Identifier;
import net.minecraft.util.Unit;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;

/**
 * El panel de /crafts: un cofre grande que se maneja con clicks.
 *
 * Pantalla 1, lista de mods: click izquierdo entra a sus recetas; click
 * derecho activa o desactiva el mod completo.
 * Pantalla 2, recetas de un mod: cada click activa o desactiva esa receta.
 */
public class CraftsPanel extends GenericContainerScreenHandler {
    private static final int ROWS = 6;
    private static final int SIZE = ROWS * 9;
    private static final int PER_PAGE = 45;

    // Botones de la fila de abajo
    private static final int PREV = 45, BACK = 46, ALL_ON = 47, INFO = 49, ALL_OFF = 51, CLOSE = 52, NEXT = 53;

    private final SimpleInventory inv;
    private final MinecraftServer server;
    private final ServerPlayerEntity viewer;

    private Map<String, List<RecipeEntry<?>>> byMod = Map.of();
    private List<String> mods = List.of();
    private String mod; // null = lista de mods
    private int page;
    private boolean changed;

    public static void open(ServerPlayerEntity player) {
        player.openHandledScreen(new SimpleNamedScreenHandlerFactory(
                (syncId, playerInv, p) -> new CraftsPanel(syncId, playerInv, new SimpleInventory(SIZE), player),
                Text.literal("LJJ Crafts").formatted(Formatting.GOLD, Formatting.BOLD)));
    }

    private CraftsPanel(int syncId, PlayerInventory playerInv, SimpleInventory inv, ServerPlayerEntity viewer) {
        super(ScreenHandlerType.GENERIC_9X6, syncId, playerInv, inv, ROWS);
        this.inv = inv;
        this.viewer = viewer;
        this.server = viewer.getServer();
        draw(); // Minecraft lo envía al jugador al abrir el panel
    }

    // ---------- Clicks ----------

    @Override
    public void onSlotClick(int slot, int button, SlotActionType action, PlayerEntity player) {
        // Nunca se mueven items: cualquier click solo cuenta como botón.
        if (slot >= 0 && slot < SIZE && (action == SlotActionType.PICKUP || action == SlotActionType.QUICK_MOVE)) {
            click(slot, button == 1);
        }
        syncState();
    }

    @Override
    public ItemStack quickMove(PlayerEntity player, int slot) {
        return ItemStack.EMPTY;
    }

    @Override
    public void onClosed(PlayerEntity player) {
        super.onClosed(player);
        // Al cerrar se actualiza el libro de recetas de todos (una sola vez).
        if (changed) LjjCrafts.syncRecipes(server);
    }

    private void click(int slot, boolean right) {
        if (slot == PREV && page > 0) page--;
        else if (slot == NEXT && page < pages() - 1) page++;
        else if (slot == CLOSE) { server.execute(viewer::closeHandledScreen); return; }
        else if (mod != null && slot == BACK) { mod = null; page = 0; }
        else if (mod != null && slot == ALL_ON) setMod(mod, true);
        else if (mod != null && slot == ALL_OFF) setMod(mod, false);
        else if (slot < PER_PAGE) {
            int index = page * PER_PAGE + slot;
            if (mod == null) {
                if (index >= mods.size()) return;
                String ns = mods.get(index);
                if (right) setMod(ns, disabledCount(ns) > 0);
                else { mod = ns; page = 0; }
            } else {
                List<RecipeEntry<?>> list = recipes();
                if (index >= list.size()) return;
                Identifier id = list.get(index).id();
                CraftsConfig.setRecipe(id, CraftsConfig.isDisabled(id));
                changed = true;
            }
        } else return;
        render();
    }

    private void setMod(String ns, boolean enabled) {
        CraftsConfig.setMod(ns, enabled);
        changed = true;
    }

    // ---------- Datos ----------

    private void load() {
        Map<String, List<RecipeEntry<?>>> map = new TreeMap<>();
        for (RecipeEntry<?> entry : server.getRecipeManager().values()) {
            map.computeIfAbsent(entry.id().getNamespace(), k -> new ArrayList<>()).add(entry);
        }
        for (List<RecipeEntry<?>> list : map.values()) {
            list.sort(Comparator.comparing((RecipeEntry<?> e) -> e.id().toString()));
        }
        byMod = map;
        List<String> names = new ArrayList<>(map.keySet());
        // Primero los mods externos (por nombre) y al final Minecraft.
        names.sort(Comparator.comparing((String ns) -> ns.equals("minecraft"))
                .thenComparing(CraftsPanel::modName, String.CASE_INSENSITIVE_ORDER));
        mods = names;
    }

    private List<RecipeEntry<?>> recipes() {
        return mod == null ? List.of() : byMod.getOrDefault(mod, List.of());
    }

    private int pages() {
        int count = mod == null ? mods.size() : recipes().size();
        return Math.max(1, (count + PER_PAGE - 1) / PER_PAGE);
    }

    private int disabledCount(String ns) {
        int n = 0;
        for (RecipeEntry<?> e : byMod.getOrDefault(ns, List.of())) if (CraftsConfig.isDisabled(e.id())) n++;
        return n;
    }

    private static String modName(String ns) {
        if (ns.equals("minecraft")) return "Minecraft";
        return FabricLoader.getInstance().getModContainer(ns)
                .map(c -> c.getMetadata().getName())
                .orElse(ns);
    }

    private ItemStack result(RecipeEntry<?> entry) {
        try {
            ItemStack out = entry.value().getResult(server.getRegistryManager());
            if (out != null && !out.isEmpty()) return out.copyWithCount(1);
        } catch (Exception ignored) {
            // Recetas especiales sin resultado fijo
        }
        return ItemStack.EMPTY;
    }

    private static String typeName(RecipeEntry<?> entry) {
        Identifier type = Registries.RECIPE_TYPE.getId(entry.value().getType());
        if (type == null) return "?";
        return switch (type.toString()) {
            case "minecraft:crafting" -> "Mesa de crafteo";
            case "minecraft:smelting" -> "Horno";
            case "minecraft:blasting" -> "Alto horno";
            case "minecraft:smoking" -> "Ahumador";
            case "minecraft:campfire_cooking" -> "Fogata";
            case "minecraft:stonecutting" -> "Cortapiedras";
            case "minecraft:smithing" -> "Mesa de herrería";
            default -> type.toString();
        };
    }

    // ---------- Dibujo ----------

    private void render() {
        draw();
        sendContentUpdates();
    }

    private void draw() {
        load();
        if (mod != null && !byMod.containsKey(mod)) mod = null;
        page = Math.min(page, pages() - 1);
        inv.clear();
        if (mod == null) renderMods();
        else renderRecipes();
        renderBar();
    }

    private void renderMods() {
        for (int slot = 0; slot < PER_PAGE; slot++) {
            int index = page * PER_PAGE + slot;
            if (index >= mods.size()) break;
            String ns = mods.get(index);
            List<RecipeEntry<?>> list = byMod.get(ns);
            int off = disabledCount(ns);
            Formatting color = off == 0 ? Formatting.GREEN : off == list.size() ? Formatting.RED : Formatting.YELLOW;
            String state = off == 0 ? "Activado" : off == list.size() ? "Desactivado" : "Parcial (" + off + " desactivadas)";

            ItemStack icon = ItemStack.EMPTY;
            for (RecipeEntry<?> e : list) {
                icon = result(e);
                if (!icon.isEmpty()) break;
            }
            if (icon.isEmpty()) icon = new ItemStack(Items.BOOK);

            decorate(icon, Text.literal(modName(ns)).formatted(color, Formatting.BOLD), List.of(
                    line("Mod: " + ns, Formatting.DARK_GRAY),
                    line("Recetas: " + list.size(), Formatting.GRAY),
                    line("Estado: " + state, color),
                    Text.empty(),
                    line("Click izquierdo: ver recetas", Formatting.YELLOW),
                    line("Click derecho: " + (off > 0 ? "activar todo" : "desactivar todo"), Formatting.YELLOW)));
            if (off == 0) icon.set(DataComponentTypes.ENCHANTMENT_GLINT_OVERRIDE, true);
            inv.setStack(slot, icon);
        }
    }

    private void renderRecipes() {
        List<RecipeEntry<?>> list = recipes();
        for (int slot = 0; slot < PER_PAGE; slot++) {
            int index = page * PER_PAGE + slot;
            if (index >= list.size()) break;
            RecipeEntry<?> entry = list.get(index);
            boolean off = CraftsConfig.isDisabled(entry.id());
            Formatting color = off ? Formatting.RED : Formatting.GREEN;

            ItemStack icon = result(entry);
            Text name = icon.isEmpty() ? Text.literal(entry.id().getPath()) : icon.getName();
            if (icon.isEmpty()) icon = new ItemStack(Items.PAPER);

            decorate(icon, name.copy().formatted(color), List.of(
                    line(entry.id().toString(), Formatting.DARK_GRAY),
                    line("Tipo: " + typeName(entry), Formatting.GRAY),
                    line(off ? "✖ Desactivada" : "✔ Activada", color),
                    Text.empty(),
                    line("Click: " + (off ? "activar" : "desactivar"), Formatting.YELLOW)));
            inv.setStack(slot, icon);
        }
    }

    private void renderBar() {
        for (int slot = PER_PAGE; slot < SIZE; slot++) {
            inv.setStack(slot, decorate(new ItemStack(Items.BLACK_STAINED_GLASS_PANE), Text.literal(" "), List.of()));
        }
        String pageText = "Página " + (page + 1) + " de " + pages();
        if (page > 0) inv.setStack(PREV, decorate(new ItemStack(Items.ARROW), Text.literal("« Anterior").formatted(Formatting.GOLD), List.of(line(pageText, Formatting.GRAY))));
        if (page < pages() - 1) inv.setStack(NEXT, decorate(new ItemStack(Items.ARROW), Text.literal("Siguiente »").formatted(Formatting.GOLD), List.of(line(pageText, Formatting.GRAY))));
        inv.setStack(CLOSE, decorate(new ItemStack(Items.BARRIER), Text.literal("Cerrar").formatted(Formatting.RED), List.of()));

        if (mod == null) {
            int total = 0, off = 0;
            for (String ns : mods) { total += byMod.get(ns).size(); off += disabledCount(ns); }
            inv.setStack(INFO, decorate(new ItemStack(Items.NETHER_STAR), Text.literal("LJJ Crafts").formatted(Formatting.GOLD, Formatting.BOLD), List.of(
                    line("Mods con recetas: " + mods.size(), Formatting.GRAY),
                    line("Recetas desactivadas: " + off + " de " + total, Formatting.GRAY),
                    line(pageText, Formatting.DARK_GRAY),
                    Text.empty(),
                    line("Verde: activado · Amarillo: parcial · Rojo: desactivado", Formatting.WHITE))));
        } else {
            int total = recipes().size(), off = disabledCount(mod);
            inv.setStack(BACK, decorate(new ItemStack(Items.OAK_DOOR), Text.literal("« Volver a los mods").formatted(Formatting.GOLD), List.of()));
            inv.setStack(ALL_ON, decorate(new ItemStack(Items.LIME_CONCRETE), Text.literal("Activar todo").formatted(Formatting.GREEN, Formatting.BOLD), List.of(line("Activa todas las recetas de " + modName(mod), Formatting.GRAY))));
            inv.setStack(ALL_OFF, decorate(new ItemStack(Items.RED_CONCRETE), Text.literal("Desactivar todo").formatted(Formatting.RED, Formatting.BOLD), List.of(line("Desactiva todas las recetas de " + modName(mod), Formatting.GRAY))));
            inv.setStack(INFO, decorate(new ItemStack(Items.BOOK), Text.literal(modName(mod)).formatted(Formatting.GOLD, Formatting.BOLD), List.of(
                    line("Mod: " + mod, Formatting.DARK_GRAY),
                    line("Recetas desactivadas: " + off + " de " + total, Formatting.GRAY),
                    line(pageText, Formatting.DARK_GRAY))));
        }
    }

    private static Text line(String text, Formatting color) {
        return Text.literal(text).formatted(color);
    }

    private static ItemStack decorate(ItemStack stack, Text name, List<Text> lore) {
        stack.set(DataComponentTypes.CUSTOM_NAME, name.copy().styled(s -> s.withItalic(false)));
        List<Text> lines = new ArrayList<>();
        for (Text t : lore) {
            MutableText copy = t.copy();
            lines.add(copy.styled(s -> s.withItalic(false)));
        }
        stack.set(DataComponentTypes.LORE, new LoreComponent(lines));
        stack.set(DataComponentTypes.HIDE_ADDITIONAL_TOOLTIP, Unit.INSTANCE);
        AttributeModifiersComponent attributes = stack.get(DataComponentTypes.ATTRIBUTE_MODIFIERS);
        if (attributes != null) stack.set(DataComponentTypes.ATTRIBUTE_MODIFIERS, attributes.withShowInTooltip(false));
        return stack;
    }
}
