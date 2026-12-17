// Kick everything off once every engine and map module is registered.
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();



})();
