const router = require('express').Router();
const env = require('../config/env');
const { login, register } = require('../controllers/auth');
const { validateLogin, validateRegister } = require('../middlewares/validation');

// Rutas canónicas del panel: vive en la raíz de /api, no bajo /auth.
// Sin esto el panel recibía 404 al iniciar sesión, registrarse y pedir la
// configuración, y nunca llegaba a cargar los artículos.
router.post('/signin', validateLogin, login);
router.post('/signup', validateRegister, register);
// Solo expone la retención de la papelera; el panel la pide al cargar el catálogo.
router.get('/config', (req, res) => {
  res.send({ trashRetentionDays: env.trashRetentionDays });
});

router.use('/auth', require('./auth'));
router.use('/users', require('./users'));
router.use('/articles', require('./articles'));
router.use('/public', require('./public'));

module.exports = router;
