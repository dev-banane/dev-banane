;(function () {
	var THEME_COLORS = { light: '#ffffff', dark: '#08080a' }
	function applyTheme(theme) {
		document.documentElement.setAttribute('data-theme', theme)
		var meta = document.getElementById('theme-color-meta')
		if (meta) meta.content = THEME_COLORS[theme] || THEME_COLORS.dark
	}
	window.__applyTheme = applyTheme
	applyTheme(localStorage.getItem('theme') || 'dark')
	document.documentElement.classList.add('js')
	if (location.hash) document.documentElement.classList.add('no-enter')
})()
