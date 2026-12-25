package app.cojam.daily;

import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.content.res.ColorStateList;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.ImageButton;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.activity.ComponentActivity;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import static android.view.ViewGroup.LayoutParams.MATCH_PARENT;
import static android.view.ViewGroup.LayoutParams.WRAP_CONTENT;

abstract class Screen extends ComponentActivity {
    static final int BLUE = 0xff124cc4, INK = 0xff0b142d, LIME = 0xffd9ff39;
    static final int WHITE = 0xffffffff, PAPER = 0xfff4f7ff, SLATE = 0xff425479;
    final ExecutorService io = Executors.newSingleThreadExecutor();
    LinearLayout body;
    LinearLayout toolbar;

    void setup() {
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        LinearLayout root = stack(LinearLayout.VERTICAL);
        root.setBackgroundColor(BLUE);
        toolbar = stack(LinearLayout.HORIZONTAL);
        toolbar.setPadding(dp(12), 0, dp(4), 0);
        root.addView(toolbar, MATCH_PARENT, WRAP_CONTENT);
        body = stack(LinearLayout.VERTICAL);
        body.setBackgroundColor(PAPER);
        root.addView(body, fill());
        ViewCompat.setOnApplyWindowInsetsListener(root, (view, insets) -> {
            Insets edges = insets.getInsets(WindowInsetsCompat.Type.systemBars()
                    | WindowInsetsCompat.Type.displayCutout() | WindowInsetsCompat.Type.ime());
            view.setPadding(edges.left, edges.top, edges.right, 0);
            body.setPadding(0, 0, 0, edges.bottom);
            return WindowInsetsCompat.CONSUMED;
        });
        setContentView(root);
    }

    static LinearLayout.LayoutParams fill() {
        return new LinearLayout.LayoutParams(MATCH_PARENT, 0, 1);
    }

    static LinearLayout.LayoutParams flexible() {
        return new LinearLayout.LayoutParams(0, WRAP_CONTENT, 1);
    }

    LinearLayout stack(int orientation) {
        LinearLayout view = new LinearLayout(this);
        view.setOrientation(orientation);
        view.setGravity(orientation == LinearLayout.HORIZONTAL ? Gravity.CENTER_VERTICAL : Gravity.CENTER_HORIZONTAL);
        return view;
    }

    int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    GradientDrawable surface(int color, int radius, int border) {
        GradientDrawable shape = new GradientDrawable();
        shape.setColor(color);
        shape.setCornerRadius(dp(radius));
        if (border > 0) shape.setStroke(dp(border), INK);
        return shape;
    }

    TextView label(String value, int size, int color, boolean emphasis) {
        TextView text = new TextView(this);
        text.setText(value);
        text.setTextSize(size);
        text.setTextColor(color);
        if (emphasis) text.setTypeface(Typeface.DEFAULT_BOLD);
        text.setLineSpacing(0, 1.12f);
        text.setPadding(0, dp(4), 0, dp(4));
        return text;
    }

    Button action(int title, int color, View.OnClickListener listener) {
        Button b = new Button(this);
        b.setAllCaps(false);
        b.setText(title);
        b.setTextColor(INK);
        b.setTextSize(15);
        b.setTypeface(Typeface.DEFAULT_BOLD);
        b.setPadding(dp(10), dp(8), dp(10), dp(8));
        b.setMinWidth(0);
        b.setMinHeight(dp(48));
        b.setOnClickListener(listener);
        paint(b, color);
        return b;
    }

    void paint(Button b, int color) {
        b.setBackground(new RippleDrawable(ColorStateList.valueOf(0x30124cc4), surface(color, 28, 2), null));
    }

    ImageButton icon(int image, int title, View.OnClickListener listener) {
        ImageButton b = new ImageButton(this);
        b.setImageResource(image);
        b.setContentDescription(getText(title));
        b.setTooltipText(getText(title));
        b.setOnClickListener(listener);
        b.setBackgroundResource(android.R.drawable.list_selector_background);
        b.setLayoutParams(new LinearLayout.LayoutParams(dp(48), dp(48)));
        return b;
    }

    @Override protected void onDestroy() {
        io.shutdownNow();
        super.onDestroy();
    }
}
