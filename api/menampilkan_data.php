<?php
include "koneksi.php";
$cari = isset($_GET['cari']) ? trim($_GET['cari']) : "";
$like = "%$cari%";

$sql = "SELECT b.Kode_buku, j.Nama_judul, k.Nama_kategori,
               p.Nama_penerbit, w.nama_penulis
        FROM buku b
        JOIN judul j     ON b.Kode_judul = j.Kode_judul
        JOIN kategori k  ON j.Kode_kategori = k.Kode_kategori
        JOIN penerbit p  ON j.Kode_penerbit = p.Kode_penerbit
        JOIN penulis w   ON j.Kode_penulis = w.Kode_penulis
        WHERE j.Nama_judul LIKE ? OR p.Nama_penerbit LIKE ? OR w.nama_penulis LIKE ?
        ORDER BY b.Kode_buku";
$st = $db->prepare($sql);
$st->bind_param("sss", $like, $like, $like);
$st->execute();
$hasil = $st->get_result();
?>
<h2>Laporan Data Buku</h2>
<form method="get">
  <input type="text" name="cari" value="<?= htmlspecialchars($cari) ?>" placeholder="Judul / penerbit / penulis">
  <button>Cari</button> <a href="laporan.php">Reset</a>
</form>
<table border="1" cellpadding="5">
  <tr><th>No</th><th>Kode Buku</th><th>Nama Judul</th><th>Kategori</th><th>Penerbit</th><th>Penulis</th></tr>
<?php $no=1; while ($r = $hasil->fetch_assoc()): ?>
  <tr>
    <td><?= $no++ ?></td>
    <td><?= htmlspecialchars($r['Kode_buku']) ?></td>
    <td><?= htmlspecialchars($r['Nama_judul']) ?></td>
    <td><?= htmlspecialchars($r['Nama_kategori']) ?></td>
    <td><?= htmlspecialchars($r['Nama_penerbit']) ?></td>
    <td><?= htmlspecialchars($r['nama_penulis']) ?></td>
  </tr>
<?php endwhile; if ($no==1) echo "<tr><td colspan='6'>Data tidak ditemukan</td></tr>"; ?>
</table>