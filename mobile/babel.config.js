module.exports = function (api) {
  api.cache(true);
  return {
    presets: ['babel-preset-expo'],
    // drizzle migrations import .sql files
    plugins: [['inline-import', { extensions: ['.sql'] }]],
  };
};
