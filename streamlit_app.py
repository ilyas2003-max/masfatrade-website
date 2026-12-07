from pathlib import Path
import streamlit as st
import streamlit.components.v1 as components

# Keep streamlit_app.py in the same folder as:
# index.html, admin.html, data.js, draft.js, and (optionally) images/

BASE_DIR = Path(__file__).resolve().parent

st.set_page_config(
    page_title="MASFA Trading",
    page_icon="🛍️",
    layout="wide",
    initial_sidebar_state="expanded",
)

def read_file(filename: str) -> str:
    path = BASE_DIR / filename
    if not path.is_file():
        st.error(f"Required project file is missing: {filename}")
        st.info(
            "Put this file in the same folder as streamlit_app.py, "
            "then restart/redeploy the app."
        )
        st.stop()
    return path.read_text(encoding="utf-8")

def build_page(html_filename: str) -> str:
    html = read_file(html_filename)
    data_js = read_file("data.js")
    draft_js = read_file("draft.js")

    # The original HTML pages load these two local JavaScript files.
    # Inline them so they also load when displayed inside Streamlit.
    html = html.replace(
        '<script src="data.js"></script>',
        "<script>\\n" + data_js + "\\n</script>",
    )
    html = html.replace(
        '<script src="draft.js"></script>',
        "<script>\\n" + draft_js + "\\n</script>",
    )

    # Streamlit serves this page inside an iframe. Preserve relative image
    # paths by converting them to URLs served by the Streamlit app where possible.
    # For a production deployment, the images folder must be included too.
    return html

st.title("MASFA Trading")
st.caption("Product catalogue and administration")

page = st.sidebar.radio(
    "Open page",
    ["Customer catalogue", "Admin panel"],
    index=0,
)

if page == "Customer catalogue":
    st.subheader("Customer catalogue")
    html = build_page("index.html")
    components.html(html, height=1100, scrolling=True)
else:
    st.subheader("Admin panel")
    st.warning(
        "This embeds your existing admin page. Its Save changes and Publish to website "
        "buttons still require a working backend API (/api/save and /api/netlify/*). "
        "This Python wrapper does not create those APIs or provide secure admin login."
    )
    html = build_page("admin.html")
    components.html(html, height=1400, scrolling=True)

st.divider()
st.caption(
    "Required files beside streamlit_app.py: index.html, admin.html, data.js, draft.js. "
    "Also include the images/ folder used by your product catalogue."
)
